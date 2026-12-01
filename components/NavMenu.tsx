"use client";
import { useEffect, useRef, useState } from "react";
import { PHONE } from "../lib/business";

export type NavMenuLink = { label: string; href: string };

interface Props {
  links: NavMenuLink[];
}

/** Mobile navigation: a 44x44px hamburger disclosure button that morphs to an X and expands
 * the nav surface downward via CSS grid-template-rows (0fr -> 1fr) using theme motion tokens.
 * Lists section links as large tap rows followed by a full-width Call link. Closes on link tap,
 * Escape (returning focus to the toggle button), outside tap, or crossing >=1024px. Above 1024px
 * the same link list is shown inline and the toggle button and mobile Call link are hidden by CSS. */
export default function NavMenu({ links }: Props) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const nav = document.querySelector<HTMLElement>(".site-nav");
    if (nav) {
      if (open) {
        nav.setAttribute("data-menu-open", "");
      } else {
        nav.removeAttribute("data-menu-open");
      }
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus();
    };

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      const nav = document.querySelector(".site-nav");
      if (nav && target && !nav.contains(target)) {
        setOpen(false);
      }
    };

    const mq = window.matchMedia("(min-width: 1024px)");
    const onMediaChange = (event: MediaQueryListEvent) => {
      if (event.matches) setOpen(false);
    };

    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    mq.addEventListener("change", onMediaChange);

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
      mq.removeEventListener("change", onMediaChange);
    };
  }, [open]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (
        e.defaultPrevented ||
        e.button !== 0 ||
        e.metaKey ||
        e.ctrlKey ||
        e.shiftKey ||
        e.altKey
      ) {
        return;
      }
      const link =
        e.target instanceof Element ? e.target.closest(".site-nav a[href^='#']") : null;
      if (!link || link.hasAttribute("data-book")) return;

      const href = link.getAttribute("href");
      if (!href || href.length < 2) return;
      const targetId = href.slice(1);
      const target = document.getElementById(targetId);
      if (!target) return;

      e.preventDefault();
      setOpen(false);

      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const behavior: ScrollBehavior = reduce ? "auto" : "smooth";

      if (targetId === "top") {
        window.scrollTo({ top: 0, behavior });
      } else {
        const navBar = document.querySelector<HTMLElement>(".site-nav .nav-bar");
        const nav = document.querySelector<HTMLElement>(".site-nav");
        const navHeight =
          navBar?.getBoundingClientRect().height ??
          nav?.getBoundingClientRect().height ??
          0;
        // Land the section's own top edge flush under the nav so its top padding frames the
        // content. Layout offsets, not getBoundingClientRect: a section still waiting on its scroll
        // reveal is translated by the reveal distance, which would land it that far off.
        let docTop = 0;
        for (let el: HTMLElement | null = target; el; el = el.offsetParent as HTMLElement | null) {
          docTop += el.offsetTop;
        }
        const top = Math.max(0, docTop - navHeight);
        window.scrollTo({ top, behavior });
      }

      history.pushState(null, "", href);
      if (!target.hasAttribute("tabindex")) {
        target.setAttribute("tabindex", "-1");
      }
      target.focus({ preventScroll: true });
    };

    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  return (
    <div className="nav-menu">
      <button
        ref={buttonRef}
        type="button"
        className="nav-toggle"
        aria-label={open ? "Close menu" : "Open menu"}
        aria-expanded={open}
        aria-controls="nav-menu"
        data-open={open ? "true" : undefined}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className="nav-toggle-icon" aria-hidden="true">
          <span className="nav-toggle-line" />
          <span className="nav-toggle-line" />
          <span className="nav-toggle-line" />
        </span>
      </button>

      <div
        className="nav-panel"
        id="nav-menu"
        data-open={open ? "true" : undefined}
      >
        <div className="nav-panel-inner">
          <div className="nav-panel-body">
          <ul className="nav-links">
            {links.map((link) => (
              <li key={link.href}>
                <a href={link.href} onClick={() => setOpen(false)}>
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
          <a
            className="nav-panel-call"
            href={PHONE.href}
            onClick={() => setOpen(false)}
          >
            Call {PHONE.display}
          </a>
          </div>
        </div>
      </div>
    </div>
  );
}
