"use client";

import Image from "next/image";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { track } from "@vercel/analytics";
import type { ServiceVideo } from "@/content/services";
import { Button } from "@/components/ui/Button";
import { practice } from "@/lib/content";
import { trackVideo } from "@/lib/analytics-events";

/**
 * A video that costs nothing until somebody asks for it.
 *
 * What loads with the page is a photograph and a button. The video element
 * does not exist until the button is pressed, so a reader who never watches
 * never downloads a byte of it, and the frame is the same 16:9 box before and
 * after, so nothing moves when it arrives.
 *
 * The booking button sits directly beneath because the video ends by telling
 * people to tap the button below it.
 */
export function VideoFeature({ video }: { video: ServiceVideo }) {
  const [started, setStarted] = useState(false);
  const player = useRef<HTMLVideoElement>(null);
  const finished = useRef(false);

  function play() {
    /* The element has to exist before this handler returns. Safari only allows
       sound when play() is called inside the tap itself, not in an effect that
       runs after it. */
    flushSync(() => setStarted(true));
    player.current?.focus({ preventScroll: true });
    player.current?.play().catch(() => {
      // Refused by the browser. The controls are on screen, so it still plays.
    });
    report("video_start");
  }

  function report(event: "video_start" | "video_complete") {
    try {
      track(event, { video: video.id });
    } catch {
      // Measurement must never be the reason a video does not play.
    }
    trackVideo(event, video.id);
  }

  return (
    <div>
      {/* Framed like a print on the wall: a rose gold edge, then a white mount,
          then the picture. The frame is padding, so the 16:9 box inside it is
          the same size before and after the video starts. */}
      <div className="video-frame">
        <div className="relative aspect-video overflow-hidden rounded-[0.65rem] bg-espresso sm:rounded-[0.8rem]">
          <Image
            src={video.poster}
            alt={started ? "" : video.posterAlt}
            fill
            priority
            fetchPriority="high"
            sizes="(max-width: 1024px) 90vw, (max-width: 1248px) 54vw, 650px"
            /* Sits the smile above the button rather than behind it. */
            className="object-cover object-[50%_68%]"
          />

          {started ? (
            <video
              ref={player}
              /* Cover, so no hairline of the photograph shows where the frame
                 rounds to a part pixel. Full screen still shows all of it. */
              className="absolute inset-0 h-full w-full object-cover"
              src={video.src}
              aria-label={video.title}
              controls
              playsInline
              onEnded={() => {
                if (finished.current) return;
                finished.current = true;
                report("video_complete");
              }}
            >
              {/* The words are already part of the picture, so this track is
                  there to be switched on rather than shown on top of them. */}
              <track
                kind="captions"
                src={video.captions}
                srcLang="en"
                label="English"
              />
            </video>
          ) : (
            <button type="button" onClick={play} className="video-cover">
              <span className="video-cta">
                <span aria-hidden="true" className="video-play">
                  <svg width="18" height="20" viewBox="0 0 18 20">
                    <path
                      d="M3 2.6v14.8a1 1 0 0 0 1.5.86l12-7.4a1 1 0 0 0 0-1.72l-12-7.4A1 1 0 0 0 3 2.6Z"
                      fill="currentColor"
                    />
                  </svg>
                </span>
                <span className="video-cta-text">{video.cta}</span>
              </span>
            </button>
          )}
        </div>
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <Button
          href="/book-an-appointment"
          variant="primary"
          className="w-full sm:w-auto"
        >
          {video.bookingLabel}
        </Button>
        {/* Below lg the fixed MobileActionBar already carries Call. */}
        <Button
          href={practice.phoneHref}
          variant="ghost"
          className="!hidden lg:!inline-flex"
        >
          Call {practice.phone}
        </Button>
      </div>

      <details className="mt-5 text-[0.95rem]">
        <summary className="tap-inline w-fit cursor-pointer font-medium text-rose-deep underline underline-offset-4">
          Read what the video says
        </summary>
        <div className="mt-3 flex flex-col gap-3 text-taupe">
          {video.transcript.map((text) => (
            <p key={text}>{text}</p>
          ))}
        </div>
      </details>
    </div>
  );
}
