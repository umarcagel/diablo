/** Access to the native browser view and its helper functions. Returns null on builds without it (older APKs, web). */
import type { ComponentType } from "react";
import type { ViewProps } from "react-native";

export type TabState = { url: string; title: string; canGoBack: boolean; canGoForward: boolean };
export type NativeEvent<T> = { nativeEvent: T };
export type DiabloWebViewProps = ViewProps & {
  url?: string;
  command?: string;
  active?: boolean;
  desktop?: boolean;
  onLoadStart?: (e: NativeEvent<TabState>) => void;
  onLoadEnd?: (e: NativeEvent<TabState>) => void;
  onTitle?: (e: NativeEvent<{ title: string; url: string }>) => void;
  onNewWindow?: (e: NativeEvent<{ url: string }>) => void;
  onDownload?: (e: NativeEvent<{ url: string; userAgent: string; contentDisposition: string; mimeType: string; length: number }>) => void;
  onResult?: (e: NativeEvent<{ id: string; value: string }>) => void;
  onBlocked?: (e: NativeEvent<{ url: string }>) => void;
  onScroll?: (e: NativeEvent<{ y: number; dy: number }>) => void;
};

let cached: ComponentType<DiabloWebViewProps> | null | undefined;

export function nativeWebView(): ComponentType<DiabloWebViewProps> | null {
  if (cached !== undefined) return cached;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const expo = require("expo") as { requireNativeView?: (name: string) => ComponentType<DiabloWebViewProps> };
    if (expo.requireNativeView) {
      cached = expo.requireNativeView("DiabloBrowser");
      return cached;
    }
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const core = require("expo-modules-core") as { requireNativeViewManager?: (name: string) => ComponentType<DiabloWebViewProps> };
    cached = core.requireNativeViewManager ? core.requireNativeViewManager("DiabloBrowser") : null;
  } catch {
    cached = null;
  }
  return cached;
}

type BrowserModule = {
  clearBrowsingData(): boolean;
  download(url: string, userAgent: string | null, contentDisposition: string | null, mimeType: string | null): string;
};

export function nativeBrowser(): BrowserModule | null {
  try {
    const m = (globalThis as { expo?: { modules?: Record<string, unknown> } }).expo?.modules?.DiabloBrowser as BrowserModule | undefined;
    return m ?? null;
  } catch {
    return null;
  }
}
