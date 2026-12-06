"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import "./analytics-consent.css";

const measurementId = "G-RJVPKWLF4Y";
const preferenceKey = "market-note.analytics-consent.v1";
const changeEvent = "market-note:analytics-consent";
type Consent = "pending" | "unset" | "granted" | "denied";
type AnalyticsWindow = Window & {
  dataLayer?: unknown[];
  gtag?: (...args: unknown[]) => void;
  "ga-disable-G-RJVPKWLF4Y"?: boolean;
};
let sessionChoice: Consent = "unset";

function getConsent(): Consent {
  try {
    const saved = localStorage.getItem(preferenceKey);
    if (saved === "granted" || saved === "denied") return saved;
  } catch {
    // A blocked storage API must not prevent the site from working.
  }
  return sessionChoice;
}

function subscribe(listener: () => void) {
  window.addEventListener(changeEvent, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(changeEvent, listener);
    window.removeEventListener("storage", listener);
  };
}

function startAnalytics() {
  const w = window as AnalyticsWindow;
  w["ga-disable-G-RJVPKWLF4Y"] = false;
  if (document.getElementById("market-note-ga4")) return;
  w.dataLayer = w.dataLayer || [];
  w.gtag = function () {
    // Google tag expects its documented Arguments-object command format.
    // eslint-disable-next-line prefer-rest-params -- Preserve the official gtag queue protocol.
    w.dataLayer?.push(arguments);
  };
  w.gtag("consent", "default", {
    analytics_storage: "granted",
    ad_storage: "denied",
    ad_user_data: "denied",
    ad_personalization: "denied",
  });
  w.gtag("js", new Date());
  w.gtag("config", measurementId, {
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
  });
  const script = document.createElement("script");
  script.id = "market-note-ga4";
  script.async = true;
  script.src = "https://www.googletagmanager.com/gtag/js?id=" + measurementId;
  document.head.appendChild(script);
}

function stopAnalytics() {
  const w = window as AnalyticsWindow;
  w["ga-disable-G-RJVPKWLF4Y"] = true;
  // Remove this site's GA cookies when consent is revoked.
  for (const entry of document.cookie.split(";")) {
    const name = entry.trim().split("=")[0];
    if (name === "_ga" || name.startsWith("_ga_")) {
      document.cookie = name + "=; Max-Age=0; path=/";
      document.cookie = name + "=; Max-Age=0; path=/; domain=" + location.hostname;
    }
  }
}

function getServerConsent(): Consent {
  return "pending";
}

export default function AnalyticsConsent() {
  const consent = useSyncExternalStore(subscribe, getConsent, getServerConsent);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    if (consent === "granted") {
      startAnalytics();
    } else if (consent === "denied") {
      const wasLoaded = !!document.getElementById("market-note-ga4");
      stopAnalytics();
      if (wasLoaded) window.location.reload();
    }
  }, [consent]);

  function choose(choice: "granted" | "denied") {
    sessionChoice = choice;
    try {
      localStorage.setItem(preferenceKey, choice);
    } catch {
      // The choice applies for this page even if storage is unavailable.
    }
    if (choice === "denied") stopAnalytics();
    setSettingsOpen(false);
    window.dispatchEvent(new Event(changeEvent));
  }

  const showNotice = consent === "unset" || settingsOpen;

  return (
    <div className="analytics-settings">
      <button className="analytics-settings-link" type="button" onClick={() => setSettingsOpen(open => !open)} aria-expanded={showNotice} aria-controls="analytics-notice">
        アクセス解析の設定
      </button>
      <span>Google Analyticsによるアクセス解析は任意です。</span>
      <section id="analytics-notice" className="analytics-notice" aria-label="アクセス解析の設定" hidden={!showNotice}>
        <p><strong>アクセス解析について</strong></p>
        <p>同意した場合のみ、Google Analytics 4を使用し、閲覧ページ・参照元・端末情報等をGoogleへ送信します。Cookieを使用し、サイト改善のために集計します。広告目的の計測は無効にしています。</p>
        <p><a href="https://policies.google.com/technologies/partner-sites?hl=ja" target="_blank" rel="noopener noreferrer">Googleによるデータ利用について</a>。設定はフッターからいつでも変更できます。</p>
        <div className="analytics-actions">
          <button type="button" onClick={() => choose("granted")}>同意する</button>
          <button type="button" onClick={() => choose("denied")}>同意しない</button>
        </div>
      </section>
    </div>
  );
}
