import { clamp, easeInOutCubic, easeOutQuart } from '../math';
import type {
  AudioAnalysis,
  LayerVisibility,
  ProjectDefinition,
  ShotState,
} from '../types';
import { evaluateCursorAt } from './cursorMath';

function isDarkHex(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 110;
}

interface MotionOverlaysProps {
  project: ProjectDefinition;
  currentTime: number;
  shot: ShotState;
  audioAnalysis?: AudioAnalysis | null;
  layerVisibility?: Partial<LayerVisibility>;
}

/**
 * Deterministic Kinetic Typography + Choreographed Multi-Cursor Overlay Layer.
 * Mounted identically in both Studio viewports and `?render=1` offline 4K renders
 * so preview and exported MP4 are 100% frame-identical.
 */
export function MotionOverlays({
  project,
  currentTime,
  shot,
  audioAnalysis,
  layerVisibility,
}: MotionOverlaysProps) {
  const showTitles = layerVisibility?.titles !== false;
  const showCursors = layerVisibility?.cursors !== false;
  const beatPunchVal = audioAnalysis ? audioAnalysis.beatPulseAt(currentTime, 0.14) : 0;

  const titles = project.timeline.titles ?? [];
  const cursors = project.timeline.cursors ?? [];

  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        overflow: 'hidden',
        zIndex: 4,
      }}
    >
      {/* ── Kinetic Typography & Registration-Mark Titles ── */}
      {showTitles &&
        titles.map((title) => {
          if (currentTime < title.startSec || currentTime > title.endSec) return null;
          const enterDur = title.enterSec ?? 0.42;
          const exitDur = title.exitSec ?? 0.35;

          const inU = easeOutQuart(clamp((currentTime - title.startSec) / Math.max(enterDur, 0.01), 0, 1));
          const outU = easeInOutCubic(
            clamp((title.endSec - currentTime) / Math.max(exitDur, 0.01), 0, 1)
          );
          const alpha = Math.min(inU, outU);
          if (alpha <= 0.004) return null;

          const yGlide = (1 - inU) * 14 - (1 - outU) * 8;
          const blurPx = (1 - inU) * 8 + (1 - outU) * 6;
          const punchScale = 1 + beatPunchVal * (title.beatPunch ?? 0);
          const scale = (0.96 + 0.04 * inU) * punchScale;

          const isHero = (title.style ?? 'hero') === 'hero';
          const isPill = title.style === 'pill';
          const isHighlightBox = title.style === 'highlight-box';
          const isDarkInk = title.theme === 'dark';

          return (
            <div
              key={title.id}
              style={{
                position: 'absolute',
                left: '50%',
                top: `${title.yPct ?? 50}%`,
                transform: `translate(-50%, calc(-50% + ${yGlide.toFixed(2)}px)) scale(${scale.toFixed(4)})`,
                opacity: alpha,
                filter: blurPx > 0.2 ? `blur(${blurPx.toFixed(2)}px)` : undefined,
                padding: isHighlightBox
                  ? '6px 24px 10px'
                  : title.registrationMarks
                    ? '20px 38px'
                    : isPill
                      ? '10px 22px'
                      : '8px 16px',
                borderRadius: isPill ? '999px' : isHighlightBox ? '4px' : undefined,
                background: isHighlightBox
                  ? 'linear-gradient(115deg, #4b79e4 0%, #7d86e8 100%)'
                  : isPill
                    ? 'rgba(18, 22, 34, 0.56)'
                    : undefined,
                border: isPill ? '1px solid rgba(255, 255, 255, 0.18)' : undefined,
                backdropFilter: isPill ? 'blur(16px)' : undefined,
                textAlign: 'center',
                whiteSpace: 'nowrap',
              }}
            >
              {/* Four subtle corner registration dots (Offloop 0:01 aesthetic) */}
              {title.registrationMarks && (
                <>
                  <span style={{ position: 'absolute', top: 0, left: 0, width: 3.5, height: 3.5, background: isDarkInk ? '#0e1015' : 'rgba(255,255,255,0.88)' }} />
                  <span style={{ position: 'absolute', top: 0, right: 0, width: 3.5, height: 3.5, background: isDarkInk ? '#0e1015' : 'rgba(255,255,255,0.88)' }} />
                  <span style={{ position: 'absolute', bottom: 0, left: 0, width: 3.5, height: 3.5, background: isDarkInk ? '#0e1015' : 'rgba(255,255,255,0.88)' }} />
                  <span style={{ position: 'absolute', bottom: 0, right: 0, width: 3.5, height: 3.5, background: isDarkInk ? '#0e1015' : 'rgba(255,255,255,0.88)' }} />
                </>
              )}

              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: isHero ? '0.26em' : '0.22em',
                  fontSize: isHero
                    ? 'clamp(30px, 5vw, 72px)'
                    : isHighlightBox
                      ? 'clamp(28px, 4.4vw, 60px)'
                      : isPill
                        ? 'clamp(14px, 1.8vw, 24px)'
                        : 'clamp(24px, 3.6vw, 52px)',
                  fontWeight: isDarkInk ? 600 : 500,
                  letterSpacing: '-0.03em',
                  color: isDarkInk ? '#0c0d12' : '#f7f9fc',
                  textShadow: isDarkInk ? 'none' : '0 4px 28px rgba(8, 14, 34, 0.28)',
                }}
              >
                {title.leadMark === 'offloop' && (
                  <svg
                    width="0.96em"
                    height="0.96em"
                    viewBox="0 0 48 48"
                    style={{ display: 'inline-block', flexShrink: 0 }}
                  >
                    <path
                      d="M12 10 C12 7 15 5 19 5 L35 5 C40 5 43 8 43 13 L43 29 C43 32 41 35 38 36 L26 42 C18 45 7 40 7 31 L7 18 C7 14 9 11 12 10 Z"
                      fill={isDarkInk ? '#0c0d12' : '#ffffff'}
                    />
                    <path
                      d="M16 17 C16 14.5 18 13 20.5 13 L30 13 C32.5 13 34 14.5 34 17 L34 26.5 C34 29 32 30.5 29.5 31 L20 33 C17.5 33.5 16 32 16 29.5 Z"
                      fill={isDarkInk ? '#f8f9fc' : '#0c0d12'}
                    />
                    <path
                      d="M27 25 L41 39"
                      stroke={isDarkInk ? '#f8f9fc' : '#0c0d12'}
                      strokeWidth="4.5"
                      strokeLinecap="round"
                    />
                  </svg>
                )}
                <span
                  style={
                    title.textGradient
                      ? {
                          background: title.textGradient,
                          WebkitBackgroundClip: 'text',
                          WebkitTextFillColor: 'transparent',
                        }
                      : undefined
                  }
                >
                  {title.text}
                </span>
                {title.badge && (
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      width: '1.06em',
                      height: '1.06em',
                      borderRadius: '0.24em',
                      background: title.badge.bgColor,
                      color: title.badge.fgColor ?? '#ffffff',
                      fontSize: '0.78em',
                      fontWeight: 600,
                      boxShadow: '0 6px 20px rgba(0, 0, 0, 0.22)',
                    }}
                  >
                    {title.badge.glyph}
                  </span>
                )}
                {title.afterBadgeText && <span>{title.afterBadgeText}</span>}
              </div>

              {title.subtitle && (
                <div
                  style={{
                    marginTop: 10,
                    fontFamily: isDarkInk ? 'var(--sans)' : 'var(--mono)',
                    fontSize: 'clamp(12px, 1.3vw, 18px)',
                    fontWeight: 400,
                    color: isDarkInk ? '#2a2c35' : 'rgba(235, 240, 250, 0.8)',
                    letterSpacing: isDarkInk ? '-0.01em' : '0.02em',
                  }}
                >
                  {title.subtitle}
                </div>
              )}
            </div>
          );
        })}

      {/* Legacy `shot.titleCard` fallback for simple single-card projects */}
      {showTitles && shot.titleCard && shot.titleCard.opacity > 0.002 && (
        <div className="title-card-overlay" style={{ opacity: shot.titleCard.opacity }}>
          <h1>{shot.titleCard.text}</h1>
          {shot.titleCard.subtitle && <p>{shot.titleCard.subtitle}</p>}
        </div>
      )}

      {/* ── Choreographed Pointers & Multiplayer Collaborator Cursors ── */}
      {showCursors &&
        cursors.map((cursor) => {
          const ev = evaluateCursorAt(cursor, currentTime);
          if (!ev.visible) return null;

          return (
            <div
              key={cursor.id}
              style={{
                position: 'absolute',
                left: `${(ev.x * 100).toFixed(3)}%`,
                top: `${(ev.y * 100).toFixed(3)}%`,
                opacity: ev.opacity,
                transform: `scale(${ev.scale.toFixed(3)})`,
                transformOrigin: 'top left',
              }}
            >
              {/* Expanding click ripple ring */}
              {ev.rippleProgress !== null && (
                <div
                  style={{
                    position: 'absolute',
                    left: -18,
                    top: -18,
                    width: 36,
                    height: 36,
                    borderRadius: '50%',
                    border: `2px solid ${cursor.color}`,
                    transform: `scale(${(0.35 + ev.rippleProgress * 1.45).toFixed(3)})`,
                    opacity: (1 - ev.rippleProgress) * 0.85,
                  }}
                />
              )}

              {/* Crisp SVG Pointer Arrow */}
              <svg
                width="20"
                height="22"
                viewBox="0 0 20 22"
                style={{
                  display: 'block',
                  filter: 'drop-shadow(0 3px 8px rgba(0, 0, 0, 0.48))',
                }}
              >
                <path
                  d="M 2 2 L 2 18 L 6.6 13.8 L 10.2 20 L 12.6 18.7 L 9.2 12.6 L 15.6 12.6 Z"
                  fill={cursor.style === 'macos' ? '#ffffff' : cursor.color}
                  stroke={cursor.style === 'macos' ? '#0e1015' : '#0a0b0e'}
                  strokeWidth="1.4"
                  strokeLinejoin="round"
                />
              </svg>

              {/* Figma-style collaborator badge */}
              {cursor.style === 'collab-badge' && cursor.label && (
                <div
                  style={{
                    position: 'absolute',
                    left: 13,
                    top: 14,
                    background: cursor.color,
                    color: isDarkHex(cursor.color) ? '#f4f6fa' : '#0b0c10',
                    fontFamily: 'var(--sans)',
                    fontSize: '10.5px',
                    fontWeight: 600,
                    padding: '2px 7px',
                    borderRadius: '999px',
                    boxShadow: '0 4px 12px rgba(0, 0, 0, 0.38)',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {cursor.label}
                </div>
              )}
            </div>
          );
        })}
    </div>
  );
}
