import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Machine } from "../../app/components/deck/music-controls";
import { MusicPlayer } from "../../app/components/deck/music-player";
import { TrackSchema } from "../../app/lib/deck/schema";
import { installAudio } from "./deck-audio-fake";

// No DOM here: keep the props of the wave as rendered, then call its handlers.
type Runtime = Record<string, (...args: unknown[]) => unknown>;
type Seen = { className?: string } | null;
const seen = vi.hoisted(() => ({
  wave: undefined as unknown,
  keep(props: { className?: string } | null) {
    if (props?.className === "wave") seen.wave = props;
  },
}));
vi.mock("react/jsx-dev-runtime", async (original) => {
  const real = await original<Runtime>();
  return {
    ...real,
    jsxDEV: (type: unknown, props: Seen, ...rest: unknown[]) => {
      seen.keep(props);
      return real.jsxDEV(type, props, ...rest);
    },
  };
});
vi.mock("react/jsx-runtime", async (original) => {
  const real = await original<Runtime>();
  const wrap =
    (name: string) => (type: unknown, props: Seen, key?: unknown) => {
      seen.keep(props);
      return real[name](type, props, key);
    };
  return { ...real, jsx: wrap("jsx"), jsxs: wrap("jsxs") };
});

beforeEach(() => {
  installAudio();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

type Name = "Down" | "Move" | "Up" | "Cancel" | "Leave";
type Pointer = { id: number; type: string; primary: boolean };
const first: Pointer = { id: 1, type: "touch", primary: true };
const mouse: Pointer = { id: 1, type: "mouse", primary: true };
const others: [string, Pointer][] = [
  ["a second finger", { id: 2, type: "touch", primary: false }],
  ["a mouse beside the finger", { id: 7, type: "mouse", primary: true }],
];

function wave() {
  const track = TrackSchema.parse({
    id: "a",
    title: { zh: "測試", en: "Test" },
    afterId: "second",
    beforeId: "first",
  });
  const player = new MusicPlayer([track], () => {});
  const seek = vi.spyOn(player, "seek").mockImplementation(() => {});
  const data = { waveform: [0.5], durationMs: 60_000, volume: 1 };
  seen.wave = undefined;
  renderToStaticMarkup(
    <Machine
      player={player}
      only={false}
      lang="zh"
      analysis={{ first: data, second: data }}
      heading="h"
      works={false}
    />,
  );
  const box = seen.wave as Record<string, ((e: unknown) => void) | undefined>;
  expect(box).toBeDefined();
  // The wave spans x 100 to 300 for the 60 seconds.
  const currentTarget = {
    getBoundingClientRect: () => ({ left: 100, top: 0, width: 200 }),
    setPointerCapture: vi.fn(),
    hasPointerCapture: () => false,
    releasePointerCapture: vi.fn(),
  };
  const child = { tagName: "path" };
  const event = (pointer: Pointer, x: number, target: object) => ({
    pointerId: pointer.id,
    pointerType: pointer.type,
    isPrimary: pointer.primary,
    button: 0,
    clientX: x,
    clientY: 50,
    target,
    currentTarget,
    preventDefault() {},
  });
  const send = (name: Name, x: number, pointer = first) =>
    box[`onPointer${name}`]?.(event(pointer, x, child));
  const lose = (from: "wave" | "child", pointer = first) =>
    box.onLostPointerCapture?.(
      event(pointer, 0, from === "wave" ? currentTarget : child),
    );
  const sought = () => seek.mock.calls.map((call) => call[0]);
  return { player, seek, send, lose, sought, currentTarget };
}

describe.each(others)("%s", (_name, second) => {
  it("cannot take over a press that has not moved yet", () => {
    const { player, seek, send, sought } = wave();
    send("Down", 150);
    send("Down", 280, second);
    send("Move", 290, second);
    send("Up", 290, second);
    send("Cancel", 290, second);
    send("Leave", 290, second);
    expect(seek).not.toHaveBeenCalled();
    send("Move", 200);
    expect(sought()).toEqual([30]);
    player.dispose();
  });

  it("cannot move, end or cancel a drag", () => {
    const { player, seek, send, lose, sought, currentTarget } = wave();
    send("Down", 150);
    send("Move", 200);
    seek.mockClear();
    send("Down", 280, second);
    send("Move", 290, second);
    send("Up", 290, second);
    send("Down", 280, second);
    send("Cancel", 290, second);
    send("Leave", 290, second);
    lose("wave", second);
    expect(seek).not.toHaveBeenCalled();
    send("Move", 250);
    expect(sought()).toEqual([45]);
    send("Up", 250);
    expect(sought()).toEqual([45, 45]);
    expect(currentTarget.setPointerCapture.mock.calls).toEqual([[1]]);
    player.dispose();
  });
});

describe("a pointer leaving the wave", () => {
  it("forgets a mouse press that had not dragged yet", () => {
    const { player, seek, send } = wave();
    send("Down", 150, mouse);
    send("Leave", 90, mouse);
    send("Move", 250, mouse);
    send("Up", 250, mouse);
    expect(seek).not.toHaveBeenCalled();
    player.dispose();
  });

  it("does not end an active drag", () => {
    const { player, send, sought } = wave();
    send("Down", 150, mouse);
    send("Move", 200, mouse);
    send("Leave", 400, mouse);
    send("Move", 250, mouse);
    expect(sought()).toEqual([30, 45]);
    player.dispose();
  });
});

describe("losing pointer capture", () => {
  it("ends the drag when the wave itself loses it", () => {
    const { player, seek, send, lose } = wave();
    send("Down", 150);
    send("Move", 200);
    seek.mockClear();
    lose("wave");
    send("Move", 250);
    send("Up", 250);
    expect(seek).not.toHaveBeenCalled();
    player.dispose();
  });

  it("keeps the drag when a child loses it", () => {
    const { player, send, lose, sought } = wave();
    send("Down", 150);
    send("Move", 200);
    lose("child");
    send("Move", 250);
    expect(sought()).toEqual([30, 45]);
    player.dispose();
  });
});
