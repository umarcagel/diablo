import { getSessionCookieName, getSessionCookieOptions } from "./_core/cookies";
import { ENV } from "./_core/env";
import { systemRouter } from "./_core/systemRouter";
import { publicProcedure, router } from "./_core/trpc";
import { transcribeAudioData, transcriptionStatus } from "./_core/voiceTranscription";
import { AgentError, runAgentStep } from "./agent/run";
import { createRateLimiter } from "./agent/rate-limit";
import { TRPCError } from "@trpc/server";
import { z } from "zod";

const agentLimiter = createRateLimiter(40, 60_000);
const voiceLimiter = createRateLimiter(20, 60_000);
const chatLimiter = createRateLimiter(30, 60_000);

function clientKey(req: { ip?: string; socket?: { remoteAddress?: string } }) {
  return req.ip ?? req.socket?.remoteAddress ?? "unknown";
}

function enforceLimit(
  limiter: ReturnType<typeof createRateLimiter>,
  req: Parameters<typeof clientKey>[0],
  what: string,
) {
  const result = limiter(clientKey(req));
  if (!result.allowed) {
    throw new TRPCError({
      code: "TOO_MANY_REQUESTS",
      message: `Too many ${what} requests. Wait ${Math.ceil(result.retryAfterMs / 1000)} seconds and try again.`,
    });
  }
}

const toolCallSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().min(1).max(64),
  arguments: z.string().max(4_000),
});

const wireMessageSchema = z.discriminatedUnion("role", [
  z.object({ role: z.literal("user"), content: z.string().max(12_000) }),
  z.object({
    role: z.literal("assistant"),
    content: z.string().max(12_000),
    toolCalls: z.array(toolCallSchema).max(4).optional(),
  }),
  z.object({
    role: z.literal("tool"),
    toolCallId: z.string().min(1).max(100),
    name: z.string().min(1).max(64),
    content: z.string().max(8_000),
  }),
]);

const agentStepInput = z.object({
  messages: z.array(wireMessageSchema).min(1).max(60),
  model: z.string().trim().max(200).optional(),
  context: z
    .object({
      timezone: z.string().trim().max(64).optional(),
      memoryLines: z.array(z.string().max(300)).max(12).optional(),
      allowedTools: z.array(z.string().max(64)).max(40).optional(),
      skillLines: z.array(z.string().max(800)).max(12).optional(),
      personaLines: z.array(z.string().max(900)).max(4).optional(),
      aboutLines: z.array(z.string().max(1000)).max(10).optional(),
    })
    .optional(),
});

const chatMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  text: z.string().trim().min(1).max(12_000),
});

const diabloSystemPrompt =
  "You are Diablo, a capable and friendly voice-first AI assistant running in an Android app. " +
  "Answer clearly and concisely for spoken playback. If the user asks for an action you cannot perform, say so plainly and suggest the next step.";

async function askOpenRouter(
  messages: z.infer<typeof chatMessageSchema>[],
  model?: string,
) {
  if (!ENV.openRouterApiKey) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "OpenRouter is not configured on the Diablo backend.",
    });
  }

  const response = await fetch(
    "https://openrouter.ai/api/v1/chat/completions",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${ENV.openRouterApiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer":
          process.env.EXPO_WEB_PREVIEW_URL ?? "https://diablo.local",
        "X-Title": "Diablo",
      },
      body: JSON.stringify({
        model: model?.trim() || "openrouter/auto",
        messages: [
          { role: "system", content: diabloSystemPrompt },
          ...messages.map(({ role, text }) => ({ role, content: text })),
        ],
        max_tokens: 600,
        temperature: 0.7,
      }),
    },
  );

  const payload = (await response.json().catch(() => null)) as {
    choices?: Array<{ message?: { content?: string | null } }>;
    model?: string;
    error?: { message?: string };
  } | null;

  if (!response.ok) {
    throw new TRPCError({
      code: response.status === 401 ? "UNAUTHORIZED" : "BAD_GATEWAY",
      message:
        payload?.error?.message ||
        `OpenRouter request failed (${response.status}).`,
    });
  }

  const text = payload?.choices?.[0]?.message?.content?.trim();
  if (!text) {
    throw new TRPCError({
      code: "BAD_GATEWAY",
      message: "OpenRouter returned an empty response.",
    });
  }

  return { text, model: payload?.model ?? model ?? "openrouter/auto" };
}

export const appRouter = router({
  // if you need to use socket.io, read and register route in server/_core/index.ts, all api should start with '/api/' so that the gateway can route correctly
  system: systemRouter,
  auth: router({
    me: publicProcedure.query((opts) => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(getSessionCookieName(ctx.req), {
        ...cookieOptions,
        maxAge: -1,
      });
      return {
        success: true,
      } as const;
    }),
  }),

  ai: router({
    chat: publicProcedure
      .input(
        z.object({
          messages: z.array(chatMessageSchema).min(1).max(40),
          model: z.string().trim().max(200).optional(),
        }),
      )
      .mutation(({ input, ctx }) => {
        enforceLimit(chatLimiter, ctx.req, "assistant");
        return askOpenRouter(input.messages, input.model);
      }),

    /**
     * One step of the typed action loop. Returns a final answer, or the
     * validated device tool calls the phone must run before calling again.
     */
    agentStep: publicProcedure.input(agentStepInput).mutation(async ({ input, ctx }) => {
      enforceLimit(agentLimiter, ctx.req, "assistant");
      try {
        return await runAgentStep(input, {
          apiKey: ENV.openRouterApiKey,
          referer: process.env.EXPO_WEB_PREVIEW_URL ?? "https://diablo.local",
        });
      } catch (error) {
        if (error instanceof AgentError) {
          console.warn(`[agent] step failed code=${error.code} status=${error.status ?? "-"}`);
          throw new TRPCError({
            code:
              error.code === "NOT_CONFIGURED"
                ? "PRECONDITION_FAILED"
                : error.code === "TIMEOUT"
                  ? "TIMEOUT"
                  : "BAD_GATEWAY",
            message: error.message,
          });
        }
        console.error("[agent] unexpected failure");
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Diablo hit an unexpected problem. Please try again.",
        });
      }
    }),
  }),

  voice: router({
    /** Which transcription providers are configured. Booleans only. */
    status: publicProcedure.query(() => transcriptionStatus()),

    transcribe: publicProcedure
      .input(
        z.object({
          audioBase64: z.string().min(1).max(24_000_000),
          mimeType: z.string().max(100).optional(),
          language: z.string().max(12).optional(),
        }),
      )
      .mutation(async ({ input, ctx }) => {
        enforceLimit(voiceLimiter, ctx.req, "voice");
        const result = await transcribeAudioData(input);
        if ("error" in result) {
          // Safe diagnostic: stage, code and per-provider reason. No audio, no keys.
          console.warn(
            `[voice] transcription failed code=${result.code} bytes~${Math.floor((input.audioBase64.length * 3) / 4)} attempts=${result.attempts
              .map((a) => `${a.provider}:${a.ok ? "ok" : (a.reason ?? "failed")}`)
              .join(";")}`,
          );
          throw new TRPCError({
            code: result.code === "NOT_CONFIGURED" ? "PRECONDITION_FAILED" : "BAD_REQUEST",
            message: `${result.error} ${result.hint} [${result.code}]`,
          });
        }
        return {
          text: result.text,
          language: result.language,
          duration: result.duration,
          provider: result.provider,
        };
      }),
  }),

  // TODO: add feature routers here, e.g.
  // todo: router({
  //   list: protectedProcedure.query(({ ctx }) =>
  //     db.getUserTodos(ctx.user.id)
  //   ),
  // }),
});

export type AppRouter = typeof appRouter;
