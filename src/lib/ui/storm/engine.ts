// The storm on WebGL 2: takes a figure (lib/ui/trace.ts) and the letters around it, and draws the frame
// for one moment of the strike (shaders.ts says what each pass does). It draws only when asked, so a
// page at rest costs nothing. Makes null where the graphics card can't hold light brighter than white.
import type { Trace } from "../trace";
import * as S from "./shaders";

export interface Moment {
  /** How far the leader has come, 0 to 1. */
  front: number;
  /** The return stroke, 0 to 1. */
  flash: number;
  /** What stays lit. */
  rest: number;
}

export interface Look {
  /** The page's own colours, 0 to 1 sRGB. */
  ground: readonly [number, number, number];
  ink: readonly [number, number, number];
  day: boolean;
}

export interface Storm {
  /** Sets the size (css pixels, and pixels to one of them) and what stands in the light: a canvas of that size with the letters on it. */
  stage(width: number, height: number, scale: number, letters: TexImageSource): void;
  figure(trace: Trace): void;
  look(look: Look): void;
  draw(moment: Moment): void;
  end(): void;
}

type Target = { texture: WebGLTexture; frame: WebGLFramebuffer; width: number; height: number };

const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

export function storm(canvas: HTMLCanvasElement): Storm | null {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "high-performance", preserveDrawingBuffer: true });
  if (!gl || !(gl.getExtension("EXT_color_buffer_float") ?? gl.getExtension("EXT_color_buffer_half_float"))) return null;

  const program = (vertex: string, fragment: string) => {
    const p = gl.createProgram();
    for (const [kind, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const s = gl.createShader(kind)!;
      gl.shaderSource(s, source);
      gl.compileShader(s);
      gl.attachShader(p, s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`storm: ${gl.getShaderInfoLog(s)}`);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`storm: ${gl.getProgramInfoLog(p)}`);
    const at = new Map<string, WebGLUniformLocation | null>();
    return { use: () => gl.useProgram(p), at: (name: string) => at.get(name) ?? (at.set(name, gl.getUniformLocation(p, name)), at.get(name)!) };
  };
  const channel = program(S.CHANNEL_VERTEX, S.CHANNEL_FRAGMENT);
  const stand = program(S.COVER, S.STAND_FRAGMENT);
  const cascade = program(S.COVER, S.CASCADE_FRAGMENT);
  const gather = program(S.COVER, S.GATHER_FRAGMENT);
  const ground = program(S.COVER, S.GROUND_FRAGMENT);
  const scene = program(S.COVER, S.SCENE_FRAGMENT);

  const texture = (mips: boolean) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };
  const target = (width: number, height: number, format: number, mips = false): Target => {
    const t = texture(mips);
    gl.texStorage2D(gl.TEXTURE_2D, mips ? Math.floor(Math.log2(Math.max(width, height))) + 1 : 1, format, width, height);
    const frame = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return { texture: t, frame, width, height };
  };
  const drop = (t: Target | null) => t && (gl.deleteTexture(t.texture), gl.deleteFramebuffer(t.frame));
  const onto = (t: Target | null) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, t?.frame ?? null);
    gl.viewport(0, 0, t?.width ?? canvas.width, t?.height ?? canvas.height);
  };
  const reads = (unit: number, t: WebGLTexture, where: WebGLUniformLocation | null) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.uniform1i(where, unit);
  };

  const none = gl.createVertexArray();
  const pieces = gl.createVertexArray();
  const buffer = gl.createBuffer();
  gl.bindVertexArray(pieces);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  for (const [i, many, off] of [[0, 4, 0], [1, 3, 16]] as const) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, many, gl.FLOAT, false, 28, off);
    gl.vertexAttribDivisor(i, 1);
  }

  const letters = texture(true);
  let made: { lit: Target; a: Target; b: Target; light: Target; line: Target; earth: Target } | null = null;
  let count = 0;
  let width = 1;
  let height = 1;
  let scale = 1;
  let grid: readonly [number, number] = [1, 1];
  let last = 5;
  let colours: Look = { ground: [0, 0, 0], ink: [1, 1, 1], day: false };

  const channels = (t: Target, m: Moment, px: number, gives: boolean) => {
    onto(t);
    channel.use();
    gl.uniform2f(channel.at("size"), width, height);
    gl.uniform1f(channel.at("front"), m.front);
    gl.uniform1f(channel.at("flash"), m.flash);
    gl.uniform1f(channel.at("rest"), m.rest);
    gl.uniform1f(channel.at("gives"), gives ? 1 : 0);
    gl.uniform1f(channel.at("least"), px);
    gl.uniform1f(channel.at("soft"), px);
    gl.bindVertexArray(pieces);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.MAX); // where channels meet, the hotter one shows
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(none);
  };

  return {
    stage(w, h, s, source) {
      [width, height, scale] = [w, h, s];
      canvas.width = Math.round(w * s);
      canvas.height = Math.round(h * s);
      // The light grid: a probe every two css pixels, on a multiple of the widest spacing so every cascade fits.
      last = 5;
      const round = (v: number) => Math.max(1, Math.ceil(v / 2 / 32)) * 32;
      grid = [round(w), round(h)];
      if (made) Object.values(made).forEach(drop);
      made = {
        lit: target(grid[0], grid[1], gl.RG16F, true),
        a: target(grid[0] * 2, grid[1] * 2, gl.R16F),
        b: target(grid[0] * 2, grid[1] * 2, gl.R16F),
        light: target(grid[0], grid[1], gl.RGBA16F),
        line: target(canvas.width, canvas.height, gl.R16F),
        earth: target(canvas.width, canvas.height, gl.RGBA8),
      };
      gl.bindTexture(gl.TEXTURE_2D, letters);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.generateMipmap(gl.TEXTURE_2D);
      // The ground doesn't change, so it is made once.
      onto(made.earth);
      gl.bindVertexArray(none);
      ground.use();
      gl.uniform2f(ground.at("size"), width, height);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    figure(t) {
      count = t.length - 1;
      let top = 1;
      for (let i = 1; i < t.length; i++) top = Math.max(top, t.flow[i]!);
      const data = new Float32Array(count * 7);
      for (let i = 1; i < t.length; i++) {
        const p = t.parent[i]!;
        data.set([t.x[p]!, t.y[p]!, t.x[i]!, t.y[i]!, t.flow[i]! / top, t.at[p]!, t.at[i]!], (i - 1) * 7);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    },
    look(l) {
      colours = l;
    },
    draw(m) {
      if (!made || gl.isContextLost()) return;
      const { lit, a, b, light, line, earth } = made;
      gl.bindVertexArray(none);
      // What gives light and what stands in its way, on the light grid.
      onto(lit);
      gl.disable(gl.BLEND);
      stand.use();
      reads(0, letters, stand.at("letters"));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      channels(lit, m, width / grid[0], true);
      gl.bindTexture(gl.TEXTURE_2D, lit.texture);
      gl.generateMipmap(gl.TEXTURE_2D);
      // The light, carried down from the longest rays to the shortest.
      cascade.use();
      gl.uniform2f(cascade.at("grid"), grid[0], grid[1]);
      gl.uniform1i(cascade.at("last"), last);
      reads(0, lit.texture, cascade.at("scene"));
      let [to, from] = [a, b];
      for (let n = last; n >= 0; n--) {
        onto(to);
        gl.uniform1i(cascade.at("n"), n);
        reads(1, from.texture, cascade.at("above"));
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        [to, from] = [from, to];
      }
      onto(light);
      gather.use();
      gl.uniform2f(gather.at("grid"), grid[0], grid[1]);
      reads(0, from.texture, gather.at("cascade"));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      // The channel at full size, then everything it lights.
      onto(line);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      channels(line, m, 1 / scale, false);
      onto(null);
      scene.use();
      reads(0, light.texture, scene.at("light"));
      reads(1, line.texture, scene.at("channel"));
      reads(2, letters, scene.at("letters"));
      gl.uniform2f(scene.at("size"), width, height);
      reads(3, earth.texture, scene.at("earth"));
      gl.uniform3f(scene.at("ground"), linear(colours.ground[0]), linear(colours.ground[1]), linear(colours.ground[2]));
      gl.uniform3f(scene.at("ink"), linear(colours.ink[0]), linear(colours.ink[1]), linear(colours.ink[2]));
      gl.uniform1f(scene.at("day"), colours.day ? 1 : 0);
      gl.uniform1f(scene.at("live"), Math.min(1, m.flash * 1.4 + (m.front < 1 ? 0.8 : 0)));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    end() {
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
