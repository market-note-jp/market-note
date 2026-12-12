import { createRoot } from "react-dom/client";
import Calendar from "./calendar";
import { today } from "./dates";
import "./globals.css";
import "./details.css";
import "./cash.css";
import "./finance.css";
import "./market.css";

const icon = document.createElement("link");
icon.rel = "icon";
icon.href = "../../favicon.svg";
document.head.appendChild(icon);
const root = document.getElementById("root")!;
if (window.self === window.top) {
  createRoot(root).render(<Calendar initial={today()} />);
} else {
  root.textContent = "マイカレンダーは単独のページで開いてください。";
}
