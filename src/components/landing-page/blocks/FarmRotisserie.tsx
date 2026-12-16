import { type CSSProperties, useEffect, useId, useRef, useState } from "react";
import type { FarmRotisserieConfig } from "@/types/landing-page";
import { useLandingMotion } from "../motion/LandingMotion";
import { observeMotion, observeOcclusion } from "../motion/motion-runtime";
import { useFarmEntrance } from "../motion/useFarmEntrance";
import { FARM_DEFAULT_ASSETS } from "./farm-market-frames";
import {
  createFarmRotisserieRenderer,
  type FarmRotisserieRenderer,
} from "./farm-rotisserie-engine";

const TURN_DURATION_MS = 2000;

function mod360(value: number) {
  return ((value % 360) + 360) % 360;
}

export function FarmRotisserie({
  id,
  config,
  targetHref,
  targetLabel,
  headingStyle,
  bodyStyle,
  labelStyle,
}: {
  id: string;
  config?: FarmRotisserieConfig;
  targetHref: string;
  targetLabel: string;
  headingStyle?: CSSProperties;
  bodyStyle?: CSSProperties;
  labelStyle?: CSSProperties;
}) {
  const uid = useId().replace(/[^A-Za-z0-9_-]/g, "");
  const { off } = useLandingMotion();
  const sectionRef = useRef<HTMLElement>(null);
  const machineRef = useRef<HTMLDivElement>(null);
  const roastRef = useRef<HTMLButtonElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [paused, setPaused] = useState(false);
  const [announcement, setAnnouncement] = useState("");

  useFarmEntrance(sectionRef, machineRef);

  const heading = config?.heading?.trim() || "Lechon";
  const headingAccent = config?.headingAccent?.trim() || "on the spit.";
  const hint = config?.hint?.trim() || "Drag the rotisserie or tap for a quarter turn.";
  const actionLabel = config?.actionLabel?.trim() || targetLabel;
  const posterUrl = config?.posterUrl || FARM_DEFAULT_ASSETS.lechonPoster;
  const turnSheetUrl = config?.turnSheetUrl || FARM_DEFAULT_ASSETS.lechonTurn;
  const hearthUrl = config?.hearthUrl || FARM_DEFAULT_ASSETS.hearth;

  // Mutable animation & gesture state stored in refs so pausing/re-entering retains exact angle.
  const stateRef = useRef({
    angle: 0,
    paused: false,
    off: false,
    eligible: false,
    occluded: false,
    ready: false,
    manual: null as null | { start: number; from: number; by: number },
    drag: null as null | { x: number; y: number; id: number; angle: number; width: number },
    ignoreTap: false,
    spinFrame: 0,
    wakeTimer: 0,
    last: 0,
    resumeAt: 0,
    renderer: null as FarmRotisserieRenderer | null,
  });

  stateRef.current.off = off;
  stateRef.current.paused = paused;

  const paintNow = () => {
    const st = stateRef.current;
    if (!st.ready) return;
    const normalized = mod360(st.angle);
    if (roastRef.current) roastRef.current.dataset.angle = normalized.toFixed(2);
    st.renderer?.paint(normalized);
  };

  const stopSpin = () => {
    const st = stateRef.current;
    if (st.wakeTimer) {
      window.clearTimeout(st.wakeTimer);
      st.wakeTimer = 0;
    }
    if (st.spinFrame) {
      cancelAnimationFrame(st.spinFrame);
      st.spinFrame = 0;
    }
    st.last = 0;
  };

  const wake = () => {
    const st = stateRef.current;
    stopSpin();
    if (
      st.eligible &&
      !st.occluded &&
      !st.off &&
      st.ready &&
      !st.drag &&
      (!st.paused || Boolean(st.manual))
    ) {
      st.spinFrame = requestAnimationFrame(spin);
    }
  };

  const spin = (now: number) => {
    const st = stateRef.current;
    st.spinFrame = 0;
    if (!st.eligible || st.occluded || !st.ready || st.drag || st.off) return;
    if (st.manual) {
      const t = Math.max(0, Math.min(1, (now - st.manual.start) / TURN_DURATION_MS));
      st.angle = st.manual.from + st.manual.by * t * t * (3 - 2 * t);
      if (t >= 1) {
        st.manual = null;
        st.resumeAt = now + 2000;
      }
    } else if (st.paused) {
      return;
    } else if (now < st.resumeAt) {
      st.wakeTimer = window.setTimeout(wake, Math.max(0, st.resumeAt - now));
      return;
    } else if (st.last) {
      st.angle += Math.min(70, now - st.last) * 0.03;
    }
    st.last = now;
    paintNow();
    st.spinFrame = requestAnimationFrame(spin);
  };

  const turnByQuarter = (sign: 1 | -1) => {
    const st = stateRef.current;
    if (!st.ready) return;
    st.manual = null;
    if (st.off) {
      st.angle += sign * 90;
      paintNow();
    } else {
      st.manual = { start: performance.now(), from: st.angle, by: sign * 90 };
      wake();
    }
    setAnnouncement(`Quarter turn ${sign > 0 ? "right" : "left"}`);
  };

  // Mount renderer, lazy-load turn sheet on viewport entry, suspend on occlusion/exit/unmount.
  // biome-ignore lint/correctness/useExhaustiveDependencies: Lifecycle owns WebGL/image/observers cleanly per turnSheetUrl.
  useEffect(() => {
    const canvas = canvasRef.current;
    const roast = roastRef.current;
    const machine = machineRef.current;
    if (!canvas || !roast || !machine) return;

    const st = stateRef.current;
    st.ready = false;
    setReady(false);
    setFailed(false);

    const sheet = new Image();
    st.eligible = false;
    st.ignoreTap = false;

    let loadedRequested = false;
    const ensureLoad = () => {
      if (loadedRequested) return;
      loadedRequested = true;
      sheet.src = turnSheetUrl;
    };

    sheet.onload = () => {
      if (sheet.naturalWidth !== 3600 || sheet.naturalHeight !== 2520) {
        setFailed(true);
        return;
      }
      st.renderer = createFarmRotisserieRenderer(canvas, sheet, machine);
      st.ready = true;
      setReady(true);
      setFailed(false);
      paintNow();
      wake();
    };
    sheet.onerror = () => {
      st.ready = false;
      setReady(false);
      setFailed(true);
      stopSpin();
    };

    const releaseDrag = (event?: PointerEvent) => {
      if (!st.drag || (event && st.drag.id !== event.pointerId)) return;
      st.drag = null;
      st.resumeAt = performance.now() + 2000;
      wake();
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!st.drag || st.drag.id !== event.pointerId) return;
      const dx = event.clientX - st.drag.x;
      const dy = event.clientY - st.drag.y;
      if (!st.ignoreTap && (Math.abs(dx) < 6 || Math.abs(dx) < Math.abs(dy))) return;
      st.ignoreTap = true;
      const delta = (dx * 360) / Math.max(1, st.drag.width);
      st.angle = st.drag.angle + (st.off ? Math.round(delta / 30) * 30 : delta);
      paintNow();
    };

    const stopMotion = observeMotion(roast, (visible) => {
      st.eligible = visible;
      if (visible) {
        ensureLoad();
        wake();
      } else {
        st.manual = null;
        releaseDrag();
        stopSpin();
      }
    });

    const stopOcclusion = observeOcclusion(machine, (occluded) => {
      st.occluded = occluded;
      if (occluded) {
        st.manual = null;
        releaseDrag();
        stopSpin();
      } else {
        wake();
      }
    });

    const onBlur = () => releaseDrag();
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", releaseDrag);
    window.addEventListener("pointercancel", releaseDrag);
    window.addEventListener("blur", onBlur);

    // If IntersectionObserver isn't available (e.g., jsdom tests), request load immediately.
    if (typeof IntersectionObserver === "undefined") {
      st.eligible = true;
      ensureLoad();
    }

    return () => {
      stopMotion();
      stopOcclusion();
      stopSpin();
      st.drag = null;
      st.manual = null;
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", releaseDrag);
      window.removeEventListener("pointercancel", releaseDrag);
      window.removeEventListener("blur", onBlur);
      sheet.onload = null;
      sheet.onerror = null;
      st.ready = false;
      st.renderer?.dispose();
      st.renderer = null;
    };
  }, [turnSheetUrl]);

  // Respond cleanly when motion preference toggles (reduced motion / motion OFF / Pause).
  // biome-ignore lint/correctness/useExhaustiveDependencies: Syncs motor loop to reduced-motion & pause flags.
  useEffect(() => {
    const st = stateRef.current;
    if (off) {
      st.manual = null;
      st.drag = null;
      stopSpin();
      paintNow();
    } else {
      wake();
    }
  }, [off, paused]);

  return (
    <section
      id={id}
      ref={sectionRef}
      data-farm-owned="spit"
      className="lp-farm-spit"
      style={{ backgroundImage: `url(${hearthUrl})` }}
      aria-label={`${heading} ${headingAccent}`}
      tabIndex={-1}
    >
      <div className="lp-farm-kitchen">
        <div className="lp-farm-fire-copy">
          <h2 style={headingStyle}>
            {heading}
            <br />
            <em>{headingAccent}</em>
          </h2>
          {!failed && (
            <p className="lp-farm-spit-hint" style={bodyStyle}>
              {hint}
            </p>
          )}
          <a className="lp-farm-primary" href={targetHref} style={labelStyle}>
            <span>{actionLabel}</span>
            <svg
              viewBox="0 0 24 24"
              width="20"
              height="20"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path d="M3 12h17m-7-7 7 7-7 7" />
            </svg>
          </a>
        </div>

        <div className="lp-farm-grill">
          <div className="lp-farm-rotisserie" ref={machineRef}>
            <div className="lp-farm-heater" aria-hidden="true" />
            <svg className="lp-farm-machine-back" viewBox="0 0 960 480" aria-hidden="true">
              <defs>
                <linearGradient id={`${uid}-sd`} x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0" stopColor="#1b1f23" />
                  <stop offset=".25" stopColor="#30363c" />
                  <stop offset=".55" stopColor="#1e2328" />
                  <stop offset=".85" stopColor="#353b42" />
                  <stop offset="1" stopColor="#171a1d" />
                </linearGradient>
                <linearGradient id={`${uid}-cg`} x1="0" y1="1" x2="0" y2="0">
                  <stop offset="0" stopColor="#ff6b1c" stopOpacity=".62" />
                  <stop offset=".35" stopColor="#b8360e" stopOpacity=".28" />
                  <stop offset=".75" stopColor="#2c140c" stopOpacity=".22" />
                  <stop offset="1" stopColor="#14181c" stopOpacity=".75" />
                </linearGradient>
                <linearGradient id={`${uid}-cb`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#3d1206" />
                  <stop offset=".38" stopColor="#b9320c" />
                  <stop offset=".72" stopColor="#ff6d1a" />
                  <stop offset="1" stopColor="#ffbe4a" />
                </linearGradient>
                <linearGradient id={`${uid}-gb`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#cfd8df" />
                  <stop offset=".45" stopColor="#5d6670" />
                  <stop offset="1" stopColor="#ff7a29" />
                </linearGradient>
                <linearGradient id={`${uid}-hi`} x1="0" y1="1" x2="0" y2="0">
                  <stop offset="0" stopColor="#c9531c" stopOpacity=".42" />
                  <stop offset=".55" stopColor="#484f56" stopOpacity=".45" />
                  <stop offset="1" stopColor="#1d2125" stopOpacity=".85" />
                </linearGradient>
              </defs>
              <rect x="424" y="0" width="112" height="28" fill={`url(#${uid}-sd)`} />
              <rect x="60" y="114" width="840" height="252" fill="#171210" fillOpacity=".56" />
              <rect x="60" y="114" width="840" height="252" fill={`url(#${uid}-cg)`} />
              <polygon points="60,114 900,114 854,152 106,152" fill={`url(#${uid}-hi)`} />
              <rect
                x="104"
                y="116"
                width="12"
                height="248"
                fill={`url(#${uid}-sd)`}
                opacity=".85"
              />
              <rect
                x="844"
                y="116"
                width="12"
                height="248"
                fill={`url(#${uid}-sd)`}
                opacity=".85"
              />
              <rect
                x="76"
                y="146"
                width="808"
                height="4.5"
                rx="2"
                fill={`url(#${uid}-gb)`}
                opacity=".6"
              />
              <rect
                x="104"
                y="168"
                width="752"
                height="3.2"
                rx="1.6"
                fill={`url(#${uid}-gb)`}
                opacity=".32"
              />
              <polygon points="60,364 106,324 854,324 900,364" fill={`url(#${uid}-cb)`} />
              <g className="lp-farm-coals">
                <path
                  d="M96,356 L124,339 L154,348 L184,334 L218,349 L252,336 L288,347 L324,335 L364,348 L404,333 L448,346 L490,334 L536,348 L578,335 L622,347 L666,334 L708,349 L748,336 L788,348 L826,337 L866,354 L886,364 H74 Z"
                  fill="#230703"
                  opacity=".82"
                />
                <g fill="#320b05" stroke="#ff7a22" strokeWidth="1.2" strokeOpacity=".75">
                  <polygon points="118,358 134,344 162,346 174,359" />
                  <polygon points="184,356 202,340 232,343 244,358" />
                  <polygon points="256,358 274,342 308,345 318,359" />
                  <polygon points="332,356 352,341 384,344 396,358" />
                  <polygon points="410,358 432,340 468,342 480,359" />
                  <polygon points="494,357 516,341 552,344 562,358" />
                  <polygon points="576,358 598,342 630,345 642,359" />
                  <polygon points="656,356 676,341 708,344 720,358" />
                  <polygon points="732,358 754,342 786,345 796,359" />
                  <polygon points="808,357 826,343 854,347 868,359" />
                </g>
                <g fill="#ffae3d" opacity=".88">
                  <polygon points="168,356 178,349 190,356" />
                  <polygon points="240,355 252,347 262,356" />
                  <polygon points="315,356 326,348 338,356" />
                  <polygon points="392,355 404,346 416,356" />
                  <polygon points="476,355 488,345 500,356" />
                  <polygon points="558,356 570,347 582,356" />
                  <polygon points="638,355 650,348 662,356" />
                  <polygon points="716,356 728,347 740,356" />
                  <polygon points="794,355 804,348 814,356" />
                </g>
              </g>
              <g stroke={`url(#${uid}-gb)`} strokeWidth="2.4" opacity=".88">
                <line x1="94" y1="334" x2="866" y2="334" />
                <line x1="84" y1="343" x2="876" y2="343" />
                <line x1="74" y1="352" x2="886" y2="352" />
                <line x1="64" y1="361" x2="896" y2="361" />
              </g>
              <g stroke="#b8c3cc" strokeOpacity=".55" strokeWidth="1.6">
                <line x1="156" y1="325" x2="128" y2="364" />
                <line x1="224" y1="325" x2="204" y2="364" />
                <line x1="292" y1="325" x2="278" y2="364" />
                <line x1="360" y1="325" x2="352" y2="364" />
                <line x1="428" y1="325" x2="424" y2="364" />
                <line x1="496" y1="325" x2="496" y2="364" />
                <line x1="564" y1="325" x2="568" y2="364" />
                <line x1="632" y1="325" x2="642" y2="364" />
                <line x1="700" y1="325" x2="716" y2="364" />
                <line x1="768" y1="325" x2="790" y2="364" />
                <line x1="836" y1="325" x2="862" y2="364" />
              </g>
            </svg>

            <button
              ref={roastRef}
              type="button"
              className={`lp-farm-roast ${ready ? "is-ready" : ""}`}
              aria-label="Turn the rotisserie — lechon manok, whole lechon, and lechon belly — a quarter turn"
              disabled={!ready}
              onClick={(event) => {
                const st = stateRef.current;
                if (!st.ignoreTap || !event.detail) turnByQuarter(1);
                st.ignoreTap = false;
              }}
              onKeyDown={(event) => {
                if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                  event.preventDefault();
                  turnByQuarter(event.key === "ArrowLeft" ? -1 : 1);
                }
              }}
              onPointerDown={(event) => {
                if (!event.isPrimary || event.button !== 0 || !stateRef.current.ready) return;
                const st = stateRef.current;
                stopSpin();
                st.ignoreTap = false;
                st.manual = null;
                st.drag = {
                  x: event.clientX,
                  y: event.clientY,
                  id: event.pointerId,
                  angle: st.angle,
                  width: roastRef.current?.getBoundingClientRect().width || 600,
                };
              }}
            >
              <img
                src={posterUrl}
                alt="Lechon manok, whole lechon, and lechon belly turning in a stainless steel rotisserie machine"
              />
              <canvas ref={canvasRef} width={960} height={480} />
            </button>

            <svg className="lp-farm-machine-front" viewBox="0 0 960 480" aria-hidden="true">
              <defs>
                <linearGradient id={`${uid}-hf`} x1="0" y1="0" x2="1" y2=".15">
                  <stop offset="0" stopColor="#5d6872" />
                  <stop offset=".16" stopColor="#c3cfd8" />
                  <stop offset=".34" stopColor="#8c98a3" />
                  <stop offset=".54" stopColor="#e5edf3" />
                  <stop offset=".76" stopColor="#7c8791" />
                  <stop offset=".92" stopColor="#b5c1ca" />
                  <stop offset="1" stopColor="#515a63" />
                </linearGradient>
                <linearGradient id={`${uid}-hl`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#e6eef4" />
                  <stop offset=".32" stopColor="#9aa7b2" />
                  <stop offset=".78" stopColor="#586169" />
                  <stop offset="1" stopColor="#d46b32" />
                </linearGradient>
                <linearGradient id={`${uid}-sp`} x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0" stopColor="#4e5760" />
                  <stop offset=".34" stopColor="#e2ebf1" />
                  <stop offset=".68" stopColor="#838e98" />
                  <stop offset="1" stopColor="#3c434a" />
                </linearGradient>
                <linearGradient id={`${uid}-tm`} x1="0" y1="0" x2="1" y2=".12">
                  <stop offset="0" stopColor="#4e565f" />
                  <stop offset=".18" stopColor="#b4c0ca" />
                  <stop offset=".42" stopColor="#76818b" />
                  <stop offset=".64" stopColor="#cfd9e1" />
                  <stop offset=".85" stopColor="#69747e" />
                  <stop offset="1" stopColor="#454d55" />
                </linearGradient>
                <linearGradient id={`${uid}-tr`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#ffaa5c" />
                  <stop offset=".26" stopColor="#eef5fa" />
                  <stop offset=".72" stopColor="#87939e" />
                  <stop offset="1" stopColor="#3f464e" />
                </linearGradient>
                <linearGradient id={`${uid}-gs`} x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stopColor="#e2ebf2" />
                  <stop offset=".5" stopColor="#8c97a2" />
                  <stop offset="1" stopColor="#3f464e" />
                </linearGradient>
                <linearGradient id={`${uid}-ve`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#2c0c05" />
                  <stop offset=".55" stopColor="#c43b0e" />
                  <stop offset="1" stopColor="#ff8524" />
                </linearGradient>
                <g id={`${uid}-spr`}>
                  <circle
                    r="21"
                    fill="none"
                    stroke={`url(#${uid}-gs)`}
                    strokeWidth="5.5"
                    strokeDasharray="5.2 5.8"
                  />
                  <circle r="17.5" fill={`url(#${uid}-gs)`} stroke="#2e343a" strokeWidth="1.4" />
                  <circle r="5.5" cx="0" cy="-9.5" fill="#1d2226" />
                  <circle r="5.5" cx="8.2" cy="4.8" fill="#1d2226" />
                  <circle r="5.5" cx="-8.2" cy="4.8" fill="#1d2226" />
                  <circle r="5.2" fill="#e8eff5" stroke="#30363c" strokeWidth="1.5" />
                  <circle r="2.1" fill="#3a4148" />
                </g>
              </defs>
              <rect
                x="410"
                y="6"
                width="140"
                height="19"
                rx="2"
                fill={`url(#${uid}-hf)`}
                stroke="#3b4249"
                strokeWidth="1.2"
              />
              <polygon
                points="184,25 776,25 922,94 38,94"
                fill={`url(#${uid}-hf)`}
                stroke="#3e464e"
                strokeWidth="1.5"
              />
              <line
                x1="184"
                y1="25"
                x2="136"
                y2="94"
                stroke="#ffffff"
                strokeOpacity=".35"
                strokeWidth="1.4"
              />
              <line
                x1="776"
                y1="25"
                x2="824"
                y2="94"
                stroke="#22272c"
                strokeOpacity=".42"
                strokeWidth="1.6"
              />
              <rect
                x="38"
                y="94"
                width="884"
                height="23"
                rx="2"
                fill={`url(#${uid}-hl)`}
                stroke="#383f47"
                strokeWidth="1.4"
              />
              <g fill="#424a52">
                <circle cx="54" cy="105" r="2.2" />
                <circle cx="240" cy="105" r="2" />
                <circle cx="480" cy="105" r="2" />
                <circle cx="720" cy="105" r="2" />
                <circle cx="906" cy="105" r="2.2" />
              </g>
              <rect
                x="44"
                y="117"
                width="17"
                height="352"
                fill={`url(#${uid}-sp)`}
                stroke="#2f353b"
                strokeWidth="1.2"
              />
              <rect
                x="899"
                y="117"
                width="17"
                height="352"
                fill={`url(#${uid}-sp)`}
                stroke="#2f353b"
                strokeWidth="1.2"
              />
              <rect
                x="44"
                y="452"
                width="872"
                height="11"
                rx="1.5"
                fill={`url(#${uid}-hl)`}
                stroke="#2c3238"
                strokeWidth="1.2"
              />
              <rect
                x="61"
                y="220"
                width="22"
                height="32"
                rx="3"
                fill={`url(#${uid}-sp)`}
                stroke="#2a3036"
                strokeWidth="1.2"
              />
              <g fill="none" strokeLinecap="round">
                <line x1="65" y1="148" x2="65" y2="394" stroke="#181c20" strokeWidth="6.5" />
                <line x1="87" y1="148" x2="87" y2="394" stroke="#181c20" strokeWidth="6.5" />
                <line
                  data-chain="back"
                  x1="65"
                  y1="148"
                  x2="65"
                  y2="394"
                  stroke="#cfd8e0"
                  strokeWidth="4"
                  strokeDasharray="5 9"
                />
                <line
                  data-chain="front"
                  x1="87"
                  y1="148"
                  x2="87"
                  y2="394"
                  stroke="#eef4f9"
                  strokeWidth="4"
                  strokeDasharray="5 9"
                />
              </g>
              <g data-sprocket="" data-cx="76" data-cy="148">
                <use
                  href={`#${uid}-spr`}
                  x="76"
                  y="148"
                  transform="translate(76 148) scale(.62) translate(-76 -148)"
                />
              </g>
              <g data-sprocket="" data-cx="76" data-cy="236">
                <use href={`#${uid}-spr`} x="76" y="236" />
              </g>
              <rect
                x="881"
                y="139"
                width="18"
                height="18"
                rx="2.5"
                fill={`url(#${uid}-sp)`}
                stroke="#2a3036"
                strokeWidth="1.1"
              />
              <rect
                x="875"
                y="221"
                width="24"
                height="30"
                rx="3"
                fill={`url(#${uid}-sp)`}
                stroke="#2a3036"
                strokeWidth="1.2"
              />
              <rect
                x="867"
                y="227"
                width="10"
                height="18"
                rx="2"
                fill={`url(#${uid}-gs)`}
                stroke="#2c3238"
                strokeWidth="1.1"
              />
              <rect
                x="48"
                y="362"
                width="864"
                height="11"
                rx="2"
                fill={`url(#${uid}-tr)`}
                stroke="#31373d"
                strokeWidth="1.2"
              />
              <rect
                x="52"
                y="373"
                width="856"
                height="79"
                fill={`url(#${uid}-tm)`}
                stroke="#31373d"
                strokeWidth="1.4"
              />
              <rect x="59" y="122" width="3" height="238" fill="#ff8438" opacity=".32" />
              <rect x="898" y="122" width="3" height="238" fill="#ff8438" opacity=".32" />
              <rect
                x="49"
                y="373"
                width="54"
                height="79"
                fill={`url(#${uid}-sp)`}
                stroke="#2c3238"
                strokeWidth="1.3"
              />
              <g data-sprocket="" data-cx="76" data-cy="394">
                <use href={`#${uid}-spr`} x="76" y="394" />
              </g>
              <rect
                x="58"
                y="421"
                width="36"
                height="22"
                rx="3"
                fill="#23282d"
                stroke="#8b96a0"
                strokeWidth="1.1"
              />
              <circle cx="67" cy="432" r="3" fill="#ff9838" />
              <rect x="75" y="429" width="13" height="6" rx="1.5" fill="#6f7a84" />
              <g fill={`url(#${uid}-ve)`} stroke="#2f353b" strokeWidth="1">
                <rect x="132" y="382" width="128" height="7" rx="3.5" />
                <rect x="358" y="382" width="244" height="7" rx="3.5" />
                <rect x="696" y="382" width="128" height="7" rx="3.5" />
              </g>
              <g className="lp-farm-bay-tags">
                <rect
                  x="112"
                  y="402"
                  width="174"
                  height="34"
                  rx="5"
                  fill="#172420"
                  fillOpacity=".94"
                  stroke="#d9e3eb"
                  strokeOpacity=".55"
                  strokeWidth="1.2"
                />
                <text x="199" y="424.5" textAnchor="middle">
                  1 · LECHON MANOK
                </text>
                <rect
                  x="384"
                  y="402"
                  width="192"
                  height="34"
                  rx="5"
                  fill="#172420"
                  fillOpacity=".94"
                  stroke="#ffda78"
                  strokeOpacity=".8"
                  strokeWidth="1.4"
                />
                <text x="480" y="424.5" textAnchor="middle" className="lp-farm-center-tag">
                  2 · WHOLE LECHON
                </text>
                <rect
                  x="676"
                  y="402"
                  width="168"
                  height="34"
                  rx="5"
                  fill="#172420"
                  fillOpacity=".94"
                  stroke="#d9e3eb"
                  strokeOpacity=".55"
                  strokeWidth="1.2"
                />
                <text x="760" y="424.5" textAnchor="middle">
                  3 · LECHON BELLY
                </text>
              </g>
            </svg>
          </div>

          {ready && !failed && (
            <div className="lp-farm-turns">
              <button
                type="button"
                className="lp-farm-round"
                aria-label="Quarter turn left"
                style={labelStyle}
                onClick={() => turnByQuarter(-1)}
              >
                <svg
                  viewBox="0 0 24 24"
                  width="20"
                  height="20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  aria-hidden="true"
                >
                  <path d="M4 10a8.5 8.5 0 1 1 .7 7M3 4v7h7" />
                </svg>
              </button>
              {!off && (
                <button
                  type="button"
                  className="lp-farm-pause"
                  aria-label={paused ? "Resume rotation" : "Pause rotation"}
                  style={labelStyle}
                  onClick={() => {
                    const next = !paused;
                    stateRef.current.manual = null;
                    stateRef.current.resumeAt = 0;
                    setPaused(next);
                    setAnnouncement(next ? "Rotation paused" : "Rotation resumed");
                  }}
                >
                  {paused ? "Resume" : "Pause"}
                </button>
              )}
              <button
                type="button"
                className="lp-farm-round"
                aria-label="Quarter turn right"
                style={labelStyle}
                onClick={() => turnByQuarter(1)}
              >
                <svg
                  viewBox="0 0 24 24"
                  width="20"
                  height="20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  style={{ transform: "scaleX(-1)" }}
                  aria-hidden="true"
                >
                  <path d="M4 10a8.5 8.5 0 1 1 .7 7M3 4v7h7" />
                </svg>
              </button>
            </div>
          )}
        </div>
      </div>
      <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {announcement}
      </p>
    </section>
  );
}
