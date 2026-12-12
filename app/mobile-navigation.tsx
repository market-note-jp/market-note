"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Menu, X } from "lucide-react";

import { siteLinks } from "./site-navigation";

export default function MobileNavigation({ plannerPath }: { plannerPath: string }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  function closeMenu() {
    setOpen(false);
    button.current?.focus();
  }
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.current?.querySelector<HTMLAnchorElement>("a")?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") { setOpen(false); button.current?.focus(); }
      if (event.key === "Tab") {
        const targets = [button.current, ...Array.from(panel.current?.querySelectorAll<HTMLAnchorElement>("a") ?? [])].filter(Boolean) as HTMLElement[];
        const first = targets[0], last = targets[targets.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    }
    const media = window.matchMedia("(min-width: 1081px)");
    const resize = () => { if (media.matches) setOpen(false); };
    document.addEventListener("keydown", onKey);
    media.addEventListener("change", resize);
    return () => { document.body.style.overflow = previous; document.removeEventListener("keydown", onKey); media.removeEventListener("change", resize); };
  }, [open]);

  return <div className="mobile-navigation">
    <button className="menu-toggle" type="button" ref={button} aria-expanded={open} aria-controls="mobile-menu" aria-label={open ? "メニューを閉じる" : "メニューを開く"} onClick={() => setOpen(!open)}>
      <span>{open ? "閉じる" : "メニュー"}</span>{open ? <X size={22} /> : <Menu size={22} />}
    </button>
    <div className="mobile-menu" id="mobile-menu" ref={panel} hidden={!open}>
      <nav aria-label="モバイルナビゲーション">
        {siteLinks.map(({ href, label }) => (
          <Link key={href} href={href} onClick={closeMenu}>
            {label}<ArrowRight size={18} aria-hidden="true" />
          </Link>
        ))}
        {/* The planner has its own HTML document without the site's analytics. */}
        <a href={plannerPath} rel="noreferrer" onClick={closeMenu}>
          マイカレンダー<ArrowRight size={18} aria-hidden="true" />
        </a>
      </nav>
    </div>
  </div>;
}
