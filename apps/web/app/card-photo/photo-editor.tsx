"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import {
  saveCardPhotoAction,
  chooseGithubPhotoAction,
  chooseInitialsAction,
  type PhotoState,
} from "./actions";

const VIEW = 280; // crop area on screen, px
const OUT = 512; // saved photo, px
const MAX_SAVED_BYTES = 150 * 1024; // saved JPEG under 150 KB (the server checks it too)
const MAX_PICKED_BYTES = 15 * 1024 * 1024; // larger originals can freeze phones

/**
 * Pick a photo, then zoom (slider) and drag to choose the square that goes on the card. The
 * browser crops it to a 512×512 JPEG, so only that is uploaded.
 */
export function PhotoEditor({
  mode,
}: {
  mode: "photo" | "initials" | "github";
}) {
  const router = useRouter();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number } | null>(null);
  const [result, setResult] = useState<PhotoState | null>(null);
  const [pending, startTransition] = useTransition();

  // Scale so the shorter side fills the square at zoom 1.
  const base = img ? VIEW / Math.min(img.width, img.height) : 1;

  function clamp(x: number, y: number, z = zoom) {
    if (!img) return { x: 0, y: 0 };
    const w = img.width * base * z;
    const h = img.height * base * z;
    const maxX = Math.max(0, (w - VIEW) / 2);
    const maxY = Math.max(0, (h - VIEW) / 2);
    return {
      x: Math.min(maxX, Math.max(-maxX, x)),
      y: Math.min(maxY, Math.max(-maxY, y)),
    };
  }

  function draw(target: HTMLCanvasElement, size: number) {
    const ctx = target.getContext("2d");
    if (!ctx || !img) return;
    const k = size / VIEW;
    const w = img.width * base * zoom * k;
    const h = img.height * base * zoom * k;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(
      img,
      (size - w) / 2 + offset.x * k,
      (size - h) / 2 + offset.y * k,
      w,
      h,
    );
  }

  useEffect(() => {
    if (canvas.current) draw(canvas.current, VIEW * 2);
  });

  function pick(file: File | undefined) {
    setResult(null);
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setResult({ error: "Choose an image file (JPEG, PNG or WebP)." });
      return;
    }
    if (file.size > MAX_PICKED_BYTES) {
      setResult({ error: "That file is over 15 MB. Choose a smaller photo." });
      return;
    }
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      setImg(image);
      setZoom(1);
      setOffset({ x: 0, y: 0 });
    };
    image.onerror = () =>
      setResult({
        error: "This photo can't be opened here. Try a JPEG or PNG.",
      });
    image.src = url;
  }

  function save() {
    if (!img) return;
    const out = document.createElement("canvas");
    out.width = OUT;
    out.height = OUT;
    draw(out, OUT);
    // Compress until the JPEG is under 150 KB (base64 is 4/3 of the bytes).
    const size = (url: string) =>
      Math.floor(((url.length - url.indexOf(",") - 1) * 3) / 4);
    let quality = 0.9;
    let dataUrl = out.toDataURL("image/jpeg", quality);
    while (size(dataUrl) > MAX_SAVED_BYTES && quality > 0.35) {
      quality -= 0.07;
      dataUrl = out.toDataURL("image/jpeg", quality);
    }
    if (size(dataUrl) > MAX_SAVED_BYTES) {
      setResult({
        error: "This photo can't be made smaller than 150 KB. Try another one.",
      });
      return;
    }
    run(
      () => saveCardPhotoAction(dataUrl),
      () => setImg(null),
    );
  }

  function run(action: () => Promise<PhotoState>, after?: () => void) {
    startTransition(async () => {
      const r = await action();
      setResult(r);
      if (!r.error) {
        after?.();
        router.refresh();
      }
    });
  }

  return (
    <div className="mt-6">
      {result?.error && (
        <p className="form-alert" role="alert">
          {result.error}
        </p>
      )}
      {result?.done && (
        <p
          className="form-alert border-(color:--green)! text-(color:--green)!"
          role="status"
        >
          {result.done}
        </p>
      )}

      {img ? (
        <div className="flex flex-col items-start gap-4">
          <canvas
            ref={canvas}
            width={VIEW * 2}
            height={VIEW * 2}
            style={{ width: VIEW, height: VIEW, touchAction: "none" }}
            className="cursor-grab rounded-full border-4 border-(color:--ice) bg-white shadow-xl active:cursor-grabbing"
            aria-label="Drag to position your photo"
            onPointerDown={(e) => {
              drag.current = {
                x: e.clientX - offset.x,
                y: e.clientY - offset.y,
              };
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (drag.current)
                setOffset(
                  clamp(e.clientX - drag.current.x, e.clientY - drag.current.y),
                );
            }}
            onPointerUp={() => (drag.current = null)}
          />
          <label className="flex w-[280px] items-center gap-3 text-sm text-(color:--muted)">
            Zoom
            <input
              type="range"
              min={1}
              max={3}
              step={0.01}
              value={zoom}
              onChange={(e) => {
                const z = Number(e.target.value);
                setZoom(z);
                setOffset((o) => clamp(o.x, o.y, z));
              }}
              className="flex-1"
            />
          </label>
          <p className="m-0 text-sm text-(color:--dim)">
            Drag the photo to position your face in the circle.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={pending}
              onClick={save}
            >
              {pending ? "Saving…" : "Save photo"}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={pending}
              onClick={() => setImg(null)}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <label className="btn btn-primary btn-sm cursor-pointer">
            Upload a photo
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              onChange={(e) => pick(e.target.files?.[0])}
            />
          </label>
          {mode !== "initials" && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={pending}
              onClick={() => run(chooseInitialsAction)}
            >
              Use my initials
            </button>
          )}
          {mode !== "github" && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={pending}
              onClick={() => run(chooseGithubPhotoAction)}
            >
              Use my GitHub photo
            </button>
          )}
        </div>
      )}
    </div>
  );
}
