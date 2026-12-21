"use client";

import Image from "next/image";
import { useRef } from "react";
import { motion, useReducedMotion, useScroll, useTransform } from "motion/react";
import { hero, practice } from "@/lib/content";
import { Button } from "@/components/ui/Button";
import styles from "./Hero.module.css";

/** Splits a headline so each line can be masked and revealed separately. */
const HEADLINE_LINES = ["Your Dentist", "in Booneville,", "Mississippi"];

export function Hero() {
  const ref = useRef<HTMLElement>(null);
  const reduceMotion = useReducedMotion();

  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start start", "end start"],
  });

  // A 4% downward shift is covered by the 4% added on each side at full zoom.
  const imageY = useTransform(scrollYProgress, [0, 1], ["0%", "4%"]);
  const imageScale = useTransform(scrollYProgress, [0, 1], [1, 1.08]);

  const cueOpacity = useTransform(scrollYProgress, [0, 0.12], [1, 0]);

  return (
    <section
      ref={ref}
      className={`${styles.hero} relative isolate flex items-end overflow-hidden bg-espresso`}
    >
      <div className={`${styles.photo} absolute inset-x-0 top-0 z-0 overflow-hidden`}>
        <motion.div
          className="hero-photo absolute inset-0"
          style={{
            y: reduceMotion ? 0 : imageY,
            scale: reduceMotion ? 1 : imageScale,
          }}
        >
          <Image
            src={hero.image}
            alt={hero.imageAlt}
            fill
            priority
            fetchPriority="high"
            quality={90}
            sizes="(min-width: 1024px) and (min-aspect-ratio: 11/10) 63vw, 100vw"
            className="object-cover"
          />
        </motion.div>
      </div>

      {/*
        A plain div, deliberately.

        This used to be a motion.div carrying scroll-linked opacity and travel,
        with will-change promoting it to its own compositing layer. Measured on
        throttled mobile, that one wrapper cost 1.8s of First Contentful Paint
        and 140ms of blocking time, and it re-fired the Largest Contentful Paint
        entry at hydration because Motion rewrites the style once it mounts. The
        copy inside it is the first thing anybody reads; nothing about a parallax
        justifies making them wait for it.

        The photograph behind still parallaxes, which is where the depth was
        coming from anyway.
      */}
      <div className={`${styles.copy} shell relative z-10 w-full`}>
        <div className={styles.column}>
          {/* Eyebrow */}
          <p className="hero-eyebrow t-eyebrow !text-linen">
            {hero.eyebrow}
          </p>

          {/* Headline, revealed line by line from behind a mask */}
          <h1 className="t-display mt-4 md:mt-6 !text-linen [&>span]:-my-[0.045em]">
            {HEADLINE_LINES.map((line, i) => (
              <span key={line} className="block overflow-hidden py-[0.09em]">
                <span
                  data-line-mask=""
                  className={`hero-line hero-line-${i + 1} block`}
                >
                  {/* Trailing space collapses in a block but keeps the
                      headline's textContent a properly spaced sentence. */}
                  {line}
                  {i < HEADLINE_LINES.length - 1 ? " " : ""}
                </span>
              </span>
            ))}
          </h1>

          {/*
            No entrance animation here, deliberately.

            This paragraph is the Largest Contentful Paint element on the
            homepage. LCP does not count an element while it sits at opacity
            zero, so animating it in cost the whole metric: it previously
            waited for hydration plus a one second delay. Painted immediately,
            LCP lands with first paint instead.
          */}
          <p className={`${styles.intro} mt-5 max-w-[30rem] text-[1.0625rem] leading-relaxed text-linen md:mt-7 md:text-[1.15rem] md:text-linen/85`}>
            {hero.subhead}
          </p>

          <div className={`${styles.actions} hero-actions mt-6 flex flex-wrap items-center gap-3 md:mt-10`}>
            <Button href={hero.primaryCta.href} variant="primary" className="w-full md:w-auto">
              {hero.primaryCta.label}
            </Button>
            <Button href={practice.phoneHref} variant="ghost" className="!hidden md:!inline-flex">
              Call {practice.phone}
            </Button>
          </div>
        </div>
      </div>

      {/* Scroll cue */}
      {/* Two layers so the entrance fade and the scroll fade do not both try
          to own opacity on the same element. */}
      <motion.div
        aria-hidden="true"
        className="absolute bottom-8 right-6 z-10 hidden md:right-10 lg:block"
        style={reduceMotion ? undefined : { opacity: cueOpacity }}
      >
        <div className="hero-cue flex items-center gap-3">
        <span className="font-[family-name:var(--font-brand)] text-[0.78rem] uppercase tracking-[0.3em] text-linen/70">
          Scroll
        </span>
        <span className="relative block h-12 w-px overflow-hidden bg-linen/25">
          <motion.span
            className="absolute inset-x-0 block h-4 bg-rose-soft"
            animate={{ y: [-16, 48] }}
              transition={{ duration: 2.4, ease: "easeInOut", repeat: Infinity }}
            />
          </span>
        </div>
      </motion.div>
    </section>
  );
}
