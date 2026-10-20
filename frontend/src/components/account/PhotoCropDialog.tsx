import { useEffect, useRef, useState, type PointerEvent } from "react";

const FRAME_SIZE = 280;
const OUTPUT_SIZE = 512;

type Position = { x: number; y: number };

function clampPosition(position: Position, width: number, height: number, zoom: number): Position {
  return {
    x: Math.max((FRAME_SIZE - width * zoom) / 2, Math.min((width * zoom - FRAME_SIZE) / 2, position.x)),
    y: Math.max((FRAME_SIZE - height * zoom) / 2, Math.min((height * zoom - FRAME_SIZE) / 2, position.y)),
  };
}

export function PhotoCropDialog({
  file,
  saving,
  error,
  onCancel,
  onSave,
}: {
  file: File;
  saving: boolean;
  error: string;
  onCancel: () => void;
  onSave: (cropped: File) => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const drag = useRef<{ pointerId: number; x: number; y: number; start: Position } | null>(null);
  const [src, setSrc] = useState("");
  const [dimensions, setDimensions] = useState<Position | null>(null);
  const [position, setPosition] = useState<Position>({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [cropError, setCropError] = useState("");

  useEffect(() => {
    dialog.current?.showModal();
    return () => dialog.current?.close();
  }, []);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const scale = dimensions ? Math.max(FRAME_SIZE / dimensions.x, FRAME_SIZE / dimensions.y) : 1;
  const width = dimensions ? dimensions.x * scale : 0;
  const height = dimensions ? dimensions.y * scale : 0;

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    if (!dimensions || saving) return;
    drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, start: position };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!drag.current || drag.current.pointerId !== event.pointerId) return;
    setPosition(clampPosition({
      x: drag.current.start.x + event.clientX - drag.current.x,
      y: drag.current.start.y + event.clientY - drag.current.y,
    }, width, height, zoom));
  }

  async function save() {
    if (!image.current || !dimensions || saving) return;
    setCropError("");
    const canvas = document.createElement("canvas");
    canvas.width = OUTPUT_SIZE;
    canvas.height = OUTPUT_SIZE;
    const context = canvas.getContext("2d");
    if (!context) {
      setCropError("Não foi possível preparar a imagem. Tente novamente.");
      return;
    }
    const ratio = OUTPUT_SIZE / FRAME_SIZE;
    context.drawImage(
      image.current,
      ((FRAME_SIZE - width * zoom) / 2 + position.x) * ratio,
      ((FRAME_SIZE - height * zoom) / 2 + position.y) * ratio,
      width * zoom * ratio,
      height * zoom * ratio,
    );
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
    if (!blob) {
      setCropError("Não foi possível recortar a foto. Tente novamente.");
      return;
    }
    await onSave(new File([blob], "foto-perfil.jpg", { type: "image/jpeg" }));
  }

  return <dialog
    ref={dialog}
    className="photo-crop-dialog"
    aria-labelledby="photo-crop-title"
    onCancel={(event) => {
      event.preventDefault();
      if (!saving) onCancel();
    }}
  >
    <p className="eyebrow">FOTO DE PERFIL</p>
    <h2 id="photo-crop-title">Ajustar enquadramento</h2>
    <p className="muted">Arraste a foto para posicioná-la no quadrado. Use o controle abaixo para aproximar.</p>
    <div
      className="photo-crop-frame"
      role="group"
      tabIndex={0}
      aria-label="Enquadramento da foto. Use as setas para mover a imagem."
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={() => { drag.current = null; }}
      onPointerCancel={() => { drag.current = null; }}
      onKeyDown={(event) => {
        const step = 10;
        const delta: Record<string, Position> = {
          ArrowLeft: { x: -step, y: 0 }, ArrowRight: { x: step, y: 0 },
          ArrowUp: { x: 0, y: -step }, ArrowDown: { x: 0, y: step },
        };
        if (!dimensions || !delta[event.key]) return;
        event.preventDefault();
        setPosition((current) => clampPosition({ x: current.x + delta[event.key].x, y: current.y + delta[event.key].y }, width, height, zoom));
      }}
    >
      <img
        ref={image}
        src={src || undefined}
        alt=""
        draggable={false}
        onLoad={(event) => setDimensions({ x: event.currentTarget.naturalWidth, y: event.currentTarget.naturalHeight })}
        onError={() => setCropError("Não foi possível abrir esta imagem. Escolha outra foto.")}
        style={{ width, height, transform: `translate(calc(-50% + ${position.x}px), calc(-50% + ${position.y}px)) scale(${zoom})`, opacity: dimensions ? 1 : 0 }}
      />
      <span className="photo-crop-guide" aria-hidden="true" />
    </div>
    <div className="photo-crop-control">
      <label htmlFor="photo-zoom">Zoom</label>
      <input id="photo-zoom" type="range" min="1" max="3" step="0.01" value={zoom} disabled={!dimensions || saving} onChange={(event) => {
        const next = Number(event.target.value);
        setZoom(next);
        setPosition((current) => clampPosition(current, width, height, next));
      }} />
    </div>
    {(cropError || error) && <p className="error-message" role="alert">{cropError || error}</p>}
    <div className="dialog-actions photo-crop-actions">
      <button className="button" type="button" disabled={saving} onClick={onCancel}>Cancelar</button>
      <button className="action-link" type="button" disabled={!dimensions || saving || !!cropError} onClick={save}>{saving ? "salvando..." : "Salvar foto"}</button>
    </div>
  </dialog>;
}
