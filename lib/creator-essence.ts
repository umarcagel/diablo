import { CADENCE } from "./cadence";
import { TONE_BASE } from "./tone-table";
import { PACE_SEED, PACE_TAIL } from "../shared/pace-table";

/** Puts the scattered marks back in order. Only the exact password and name can open the result. */
export const essence = (): string => PACE_SEED[0] + CADENCE.b + CADENCE.c + TONE_BASE[1] + PACE_TAIL;
