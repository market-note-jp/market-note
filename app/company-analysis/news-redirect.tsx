"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function NewsRedirect() {
  const router = useRouter();
  useEffect(() => {
    const company = new URLSearchParams(window.location.search).get("company")?.trim();
    const query = company ? `?q=${encodeURIComponent(company.slice(0, 300))}#news-results` : "";
    router.replace(`/news/${query}`);
  }, [router]);
  return null;
}
