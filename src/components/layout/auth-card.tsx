import Image from "next/image";
import type { ReactNode } from "react";
import { Brand } from "./brand";

/**
 * Pre-login screens (login, join, forced password change).
 * Every breakpoint gets the full-bleed hero image as the background (mobile included); the form sits on a frosted
 * glass card. Desktop adds a brand / tagline column on the left. Motion (slow image drift, floating glows, staggered
 * rise) is disabled by prefers-reduced-motion in globals.css.
 */
export function AuthCard({
  title,
  subtitle,
  eyebrow,
  children,
}: {
  title: string;
  subtitle?: string;
  eyebrow?: string;
  children: ReactNode;
}) {
  return (
    <div className="bg-sidebar relative isolate min-h-dvh overflow-hidden">
      <Image
        src="/images/hero-estate.svg"
        alt=""
        fill
        priority
        sizes="100vw"
        aria-hidden
        className="animate-hero -z-30 object-cover object-[62%_center]"
      />
      <div
        aria-hidden
        className="from-sidebar/90 via-sidebar/55 to-sidebar/85 lg:from-sidebar/90 lg:via-sidebar/35 lg:to-sidebar/70 absolute inset-0 -z-20 bg-gradient-to-b lg:bg-gradient-to-r"
      />
      <div
        aria-hidden
        className="bg-accent/25 animate-float absolute -top-24 -left-24 -z-10 h-72 w-72 rounded-full blur-3xl"
      />
      <div
        aria-hidden
        className="bg-primary/40 animate-float absolute -right-20 -bottom-24 -z-10 h-80 w-80 rounded-full blur-3xl [animation-delay:-6s]"
      />

      <div className="mx-auto grid min-h-dvh w-full max-w-7xl grid-rows-[auto_1fr] px-5 py-6 sm:px-8 lg:grid-cols-[1.1fr_0.9fr] lg:grid-rows-1 lg:gap-12 lg:px-12 lg:py-0">
        <div className="flex flex-col justify-between lg:py-12">
          <Brand className="animate-fade" />
          <div className="animate-rise hidden max-w-md lg:block">
            <div className="bg-accent mb-5 h-0.5 w-12" />
            <p className="text-hero-shadow text-[40px] leading-[1.1] font-semibold tracking-tight text-white">
              Building Better <span className="text-accent">Tomorrow</span>
            </p>
            <p className="text-hero-shadow mt-4 text-[15px] text-white/80">
              Plots, customers and teams, managed in one secure workspace.
            </p>
          </div>
          <div className="hidden lg:block" />
        </div>

        <main className="flex items-center justify-center py-8 lg:py-12">
          <div className="animate-rise [&_form>*]:animate-rise w-full max-w-[420px] rounded-3xl border border-white/30 bg-white/90 p-6 shadow-[0_24px_60px_-12px_rgb(0_0_0/0.55)] backdrop-blur-xl sm:p-8 [&_form>*:nth-child(2)]:[animation-delay:80ms] [&_form>*:nth-child(3)]:[animation-delay:140ms] [&_form>*:nth-child(4)]:[animation-delay:200ms] [&_form>*:nth-child(5)]:[animation-delay:260ms]">
            {eyebrow && <p className="text-primary text-eyebrow mb-1.5">{eyebrow}</p>}
            <h1 className="text-ink text-[28px] leading-tight font-semibold tracking-tight [text-shadow:0_2px_10px_rgb(31_111_84/0.25)]">
              {title}
            </h1>
            {subtitle ? (
              <p className="text-muted mt-1.5 mb-6">{subtitle}</p>
            ) : (
              <div className="mb-6" />
            )}
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
