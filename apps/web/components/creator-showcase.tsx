'use client';

import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Eye,
  Pause,
  Play,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { showcaseClips } from '../lib/showcase';

function circularOffset(index: number, active: number, total: number) {
  let diff = index - active;
  if (diff > total / 2) diff -= total;
  if (diff < -total / 2) diff += total;
  return diff;
}

export function CreatorShowcase() {
  const [active, setActive] = useState(0);
  const [muted, setMuted] = useState(true);
  const [paused, setPaused] = useState(false);
  const [inView, setInView] = useState(false);
  const sectionRef = useRef<HTMLElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const touchStartX = useRef<number | null>(null);
  const total = showcaseClips.length;

  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        setInView(Boolean(entries[0]?.isIntersecting));
      },
      { threshold: 0.25 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = muted;
    if (inView && !paused) {
      void video.play().catch(() => {});
    } else {
      video.pause();
    }
  }, [active, inView, muted, paused]);

  function go(nextIndex: number) {
    setPaused(false);
    setActive(((nextIndex % total) + total) % total);
  }

  function step(delta: number) {
    go(active + delta);
  }

  const current = showcaseClips[active];

  return (
    <section
      ref={sectionRef}
      className="showcase-section"
      id="results"
      aria-labelledby="showcase-heading"
    >
      <div className="showcase-header">
        <div className="eyebrow">
          <span className="tiny-line" />
          REAL CREATOR RESULTS
        </div>
        <h2 id="showcase-heading">Built for clips that stand out.</h2>
        <p>
          31.9M+ combined views — spin through real TikTok uploads optimized
          with Forge Quality.
        </p>
      </div>

      <div
        className="showcase-wheel"
        tabIndex={0}
        role="region"
        aria-roledescription="carousel"
        aria-label="Creator TikTok results carousel"
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') {
            e.preventDefault();
            step(-1);
          } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            step(1);
          } else if (e.key === ' ') {
            e.preventDefault();
            setPaused((p) => !p);
          }
        }}
        onTouchStart={(e) => {
          touchStartX.current = e.touches[0]?.clientX ?? null;
        }}
        onTouchEnd={(e) => {
          if (touchStartX.current === null) return;
          const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
          const dx = endX - touchStartX.current;
          touchStartX.current = null;
          if (Math.abs(dx) > 42) step(dx < 0 ? 1 : -1);
        }}
      >
        <button
          type="button"
          className="showcase-nav showcase-nav-prev"
          aria-label="Previous creator video"
          onClick={() => step(-1)}
        >
          <ChevronLeft size={22} />
        </button>

        <div className="showcase-stage">
          {showcaseClips.map((clip, index) => {
            const offset = circularOffset(index, active, total);
            const abs = Math.abs(offset);
            const isCenter = offset === 0;
            const visible = abs <= 2;

            return (
              <article
                key={clip.id}
                className={`showcase-card ${isCenter ? 'is-center' : ''}`}
                data-offset={Math.max(-3, Math.min(3, offset))}
                aria-hidden={!visible}
                onClick={() => {
                  if (!isCenter) go(index);
                  else setPaused((p) => !p);
                }}
              >
                <div className="showcase-phone">
                  {isCenter ? (
                    <video
                      key={clip.id}
                      ref={videoRef}
                      src={clip.video}
                      poster={clip.poster}
                      className="showcase-video"
                      autoPlay
                      muted={muted}
                      loop
                      playsInline
                      preload="metadata"
                    />
                  ) : (
                    <Image
                      src={clip.poster}
                      alt={`${clip.handle} — ${clip.title}`}
                      fill
                      sizes="(max-width: 640px) 260px, 310px"
                      className="showcase-poster"
                    />
                  )}
                  <div className="showcase-card-shade" />
                  <div className="showcase-card-top">
                    <span className="showcase-pill">{clip.badge}</span>
                    <span className="showcase-views">
                      <Eye size={12} aria-hidden="true" />
                      {clip.views}
                    </span>
                  </div>
                  {isCenter && paused && (
                    <button
                      type="button"
                      className="showcase-play"
                      aria-label={`Play ${clip.handle} video`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setPaused(false);
                      }}
                    >
                      <Play size={24} fill="currentColor" />
                    </button>
                  )}
                  <div className="showcase-card-bottom">
                    <div className="showcase-card-meta">
                      <span className="showcase-handle">{clip.handle}</span>
                      <p className="showcase-title">{clip.title}</p>
                    </div>
                    {isCenter && (
                      <div className="showcase-controls">
                        <button
                          type="button"
                          className="showcase-ctrl-btn"
                          aria-label={muted ? 'Unmute video' : 'Mute video'}
                          onClick={(e) => {
                            e.stopPropagation();
                            setMuted((m) => !m);
                          }}
                        >
                          {muted ? (
                            <VolumeX size={15} />
                          ) : (
                            <Volume2 size={15} />
                          )}
                        </button>
                        <button
                          type="button"
                          className="showcase-ctrl-btn"
                          aria-label={paused ? 'Play video' : 'Pause video'}
                          onClick={(e) => {
                            e.stopPropagation();
                            setPaused((p) => !p);
                          }}
                        >
                          {paused ? <Play size={15} /> : <Pause size={15} />}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>

        <button
          type="button"
          className="showcase-nav showcase-nav-next"
          aria-label="Next creator video"
          onClick={() => step(1)}
        >
          <ChevronRight size={22} />
        </button>
      </div>

      <div className="showcase-footer">
        <div className="showcase-dots" role="tablist" aria-label="Choose video">
          {showcaseClips.map((clip, index) => (
            <button
              key={clip.id}
              type="button"
              role="tab"
              aria-selected={index === active}
              aria-label={`Show ${clip.handle} — ${clip.title}`}
              className={`showcase-dot ${index === active ? 'is-active' : ''}`}
              onClick={() => go(index)}
            />
          ))}
        </div>
        <a
          href={current.url}
          target="_blank"
          rel="noopener noreferrer"
          className="showcase-tiktok-link"
        >
          Watch full clip from {current.handle} on TikTok
          <ArrowUpRight size={15} aria-hidden="true" />
        </a>
      </div>
    </section>
  );
}
