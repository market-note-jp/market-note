export const siteUrl = process.env.GITHUB_ACTIONS === "true"
  ? "https://market-note-jp.github.io/market-note/"
  : "https://market-note-jp.ktsht.chatgpt.site/";

export const articleFeedUrl = new URL("feed.xml", siteUrl).href;
