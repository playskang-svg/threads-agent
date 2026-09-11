import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "Threads Desk · 운영실",
  description: "Threads 콘텐츠와 예약 발행을 한곳에서 관리하세요.",
  robots: { index: false, follow: false },
};
export default function Layout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
