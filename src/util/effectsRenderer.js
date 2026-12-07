// effectsRenderer.js — Runs a layer's EFFECTS (Basic Color, Tint), and a hit's clip
// effects on top, on its picture on the graphics card, for the Viewer and Export Video.
// Give it a picture and the effects; it hands back a new picture (an ImageBitmap) with
// the look applied. The original is never touched. The math itself lives in effects.js.
//
// New concept — WebGL: the browser's way to run small programs on the graphics card. We
// load the picture as a "texture", draw one rectangle covering the whole canvas, and the
// shader (from effects.js) works out every pixel's new color at once.

import { VERTEX_SHADER, FRAGMENT_SHADER, effectUniforms } from './effects.js';

export class EffectsRenderer {
  constructor() {
    this.canvas = new OffscreenCanvas(1, 1);
    // premultipliedAlpha: false keeps see-through pixels' colors exactly as they are.
    const gl = this.canvas.getContext('webgl2', { premultipliedAlpha: false, antialias: false, preserveDrawingBuffer: false });
    this.gl = gl;
    if (!gl) return; // (no graphics card support: the Viewer then shows pictures without effects)
    const shader = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERTEX_SHADER));
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAGMENT_SHADER));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    this.prog = prog;
    // One rectangle (two triangles) covering the whole canvas.
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    this.tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.uniforms = {};
    for (const name of ['passes', 'whiteBalance', 'exposure', 'contrast', 'saturation', 'hueCos', 'hueSin', 'tintAmount', 'tintBlack', 'tintWhite', 'unpremultiply']) {
      // (The settings are lists of two, one per set: their location is the list's start.)
      this.uniforms[name] = gl.getUniformLocation(prog, name) ?? gl.getUniformLocation(prog, `${name}[0]`);
    }
  }

  get ok() {
    return Boolean(this.gl && this.prog);
  }

  // The picture `source` (an ImageBitmap or canvas) with the effects `fx` (one set, or
  // [layer's, clip's]), at w × h.
  // Returns an ImageBitmap, or null if the graphics card can't do it.
  render(source, w, h, fx) {
    if (!this.ok) return null;
    const gl = this.gl;
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    gl.viewport(0, 0, w, h);
    gl.useProgram(this.prog);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    // (Picture rows go top to bottom and the graphics card counts bottom to top; the
    // shader flips it, since the browser ignores a flip setting for some kinds of picture.)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    // One set, or a list of up to two (a layer's effects, then its hit's clip effects):
    // applied one after the other, in the same pass.
    const sets = (Array.isArray(fx) ? fx : [fx]).slice(0, 2);
    const us = sets.map((set) => effectUniforms(set));
    while (us.length < 2) us.push(effectUniforms(null)); // (unused slot: neutral)
    const U = this.uniforms;
    const flat = (name) => new Float32Array(us.flatMap((u) => u[name]));
    gl.uniform1i(U.passes, sets.length);
    gl.uniform3fv(U.whiteBalance, flat('whiteBalance'));
    gl.uniform1fv(U.exposure, flat('exposure'));
    gl.uniform1fv(U.contrast, flat('contrast'));
    gl.uniform1fv(U.saturation, flat('saturation'));
    gl.uniform1fv(U.hueCos, flat('hueCos'));
    gl.uniform1fv(U.hueSin, flat('hueSin'));
    gl.uniform1fv(U.tintAmount, flat('tintAmount'));
    gl.uniform3fv(U.tintBlack, flat('tintBlack'));
    gl.uniform3fv(U.tintWhite, flat('tintWhite'));
    // A bitmap reaches the graphics card premultiplied (the browser ignores the setting
    // above for those); a canvas doesn't. The shader undoes it for bitmaps.
    gl.uniform1i(U.unpremultiply, typeof ImageBitmap !== 'undefined' && source instanceof ImageBitmap ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    return this.canvas.transferToImageBitmap();
  }
}
