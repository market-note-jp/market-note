"use client";

import { useEffect } from "react";
import "./analytics-consent.css";

const measurementId = "G-RJVPKWLF4Y";
const preferenceKey = "market-note.analytics-consent.v1";
type AnalyticsWindow = Window & {
  dataLayer?: unknown[];
  gtag?: (...args: unknown[]) => void;
  "ga-disable-G-RJVPKWLF4Y"?: boolean;
};

function startAnalytics() {
  const w = window as AnalyticsWindow;
  // Local copies of the Pages export and automated browser checks share this bundle.
  if (w.location.origin !== "https://market-note-jp.github.io" ||
      !w.location.pathname.startsWith("/market-note/") || w.navigator.webdriver) return;
  // Respect a previous explicit rejection and any existing Google opt-out.
  try {
    if (localStorage.getItem(preferenceKey) === "denied") {
      w["ga-disable-G-RJVPKWLF4Y"] = true;
      return;
    }
  } catch {
    // Storage may be unavailable; do not break page rendering.
  }
  if (w["ga-disable-G-RJVPKWLF4Y"] || document.getElementById("market-note-ga4")) return;

  w.dataLayer = w.dataLayer || [];
  w.gtag = function () {
    // Preserve the documented Google tag command format.
    // eslint-disable-next-line prefer-rest-params -- Google tag uses Arguments objects.
    w.dataLayer?.push(arguments);
  };
  // No advertising storage or advertising personalization in any region.
  // Outside Japan, default to cookieless analytics rather than storing analytics cookies.
  w.gtag("consent", "default", {
    analytics_storage: "denied",
    ad_storage: "denied",
    ad_user_data: "denied",
    ad_personalization: "denied",
  });
  w.gtag("consent", "default", {
    analytics_storage: "granted",
    region: ["JP"],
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

export default function AnalyticsConsent() {
  useEffect(() => {
    startAnalytics();
  }, []);

  return (
    <div className="analytics-settings">
      <p><strong>プライバシーポリシー・外部送信について</strong></p>
      <p>当サイトは利用状況の把握とサービス改善を目的に、Google LLCのGoogle Analytics 4を使用します。閲覧ページ、参照元、利用日時、端末・ブラウザ情報、Cookie等の識別子（日本向けの計測）をGoogleに送信し、アクセス状況の集計に利用します。日本以外ではアクセス解析用Cookieを使用しない初期設定としています。広告向けの計測設定は無効です。</p>
      <p><a href="https://policies.google.com/technologies/partner-sites?hl=ja" target="_blank" rel="noopener noreferrer">Googleによるデータ利用について</a>・<a href="https://support.google.com/analytics/answer/181881?hl=ja" target="_blank" rel="noopener noreferrer">Google Analyticsのプライバシー機能</a></p>
    </div>
  );
}
