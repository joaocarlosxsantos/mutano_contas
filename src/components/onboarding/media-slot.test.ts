import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Locale } from "@/lib/i18n/config";

const language = vi.hoisted(() => ({ value: "pt-BR" as Locale }));
vi.mock("@/lib/i18n/context", () => ({ useLocale: () => language.value }));

import {
  MOBILE_MEDIA_QUERY,
  OnboardingMediaSlot,
  resolveMediaDevice,
  resolveMediaSrc,
} from "./media-slot";

beforeEach(() => {
  language.value = "pt-BR";
});

describe("OnboardingMediaSlot device resolution", () => {
  it("uses the expected mobile breakpoint query", () => {
    expect(MOBILE_MEDIA_QUERY).toBe("(max-width: 767px)");
  });

  it("stays on desktop when mobileSrc is not provided", () => {
    expect(
      resolveMediaDevice({
        hasMobileSrc: false,
        isMobileViewport: true,
        manualDevice: "mobile",
      }),
    ).toBe("desktop");

    expect(
      resolveMediaSrc({
        src: "/onboarding/v1-desktop.mp4",
        device: "mobile",
      }),
    ).toBe("/onboarding/v1-desktop.mp4");
  });

  it("selects mobile automatically on mobile viewports and allows manual override", () => {
    expect(
      resolveMediaDevice({
        hasMobileSrc: true,
        isMobileViewport: false,
        manualDevice: null,
      }),
    ).toBe("desktop");

    expect(
      resolveMediaDevice({
        hasMobileSrc: true,
        isMobileViewport: true,
        manualDevice: null,
      }),
    ).toBe("mobile");

    expect(
      resolveMediaDevice({
        hasMobileSrc: true,
        isMobileViewport: true,
        manualDevice: "desktop",
      }),
    ).toBe("desktop");

    expect(
      resolveMediaDevice({
        hasMobileSrc: true,
        isMobileViewport: false,
        manualDevice: "mobile",
      }),
    ).toBe("mobile");

    expect(
      resolveMediaSrc({
        src: "/onboarding/v1-desktop.mp4",
        mobileSrc: "/onboarding/v1-mobile.mp4",
        device: "mobile",
      }),
    ).toBe("/onboarding/v1-mobile.mp4");
  });
});

describe("OnboardingMediaSlot rendering", () => {
  it("remains backwards compatible without mobileSrc", () => {
    const html = renderToStaticMarkup(
      createElement(OnboardingMediaSlot, {
        type: "video",
        src: "/onboarding/v-apple-pay.mp4",
        alt: "Apple Pay demo",
        caption: "Caption",
      }),
    );

    expect(html).toContain('src="/onboarding/v-apple-pay.mp4"');
    expect(html).not.toContain("Versão do vídeo");
    expect(html).not.toContain("Versão celular");
  });

  it("defaults to desktop src during SSR and renders accessible device switcher when mobileSrc is set", () => {
    const html = renderToStaticMarkup(
      createElement(OnboardingMediaSlot, {
        type: "video",
        src: "/onboarding/v1-desktop.mp4",
        mobileSrc: "/onboarding/v1-mobile.mp4",
        alt: "Pluggy Passport demo",
        caption: "Video 1",
        transcript: "Summary",
      }),
    );

    expect(html).toContain('src="/onboarding/v1-desktop.mp4"');
    expect(html).not.toContain('src="/onboarding/v1-mobile.mp4"');
    expect(html).toContain('role="group"');
    expect(html).toContain('aria-label="Versão do vídeo"');
    expect(html).toContain("Versão computador");
    expect(html).toContain("Versão celular");
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain("min-h-11 sm:min-h-8");
  });

  it("localizes device switcher labels to English", () => {
    language.value = "en";
    const html = renderToStaticMarkup(
      createElement(OnboardingMediaSlot, {
        type: "video",
        src: "/onboarding/v1-desktop.mp4",
        mobileSrc: "/onboarding/v1-mobile.mp4",
        alt: "Pluggy Passport demo",
        caption: "Video 1",
      }),
    );

    expect(html).toContain('aria-label="Video version"');
    expect(html).toContain("Desktop version");
    expect(html).toContain("Mobile version");
  });
});
