import type { Page } from '@playwright/test';

/** Every shader adds one step of brightness instead of a colour, so the picture tells how often each pixel was worked out. Must run before the game does. */
export async function countShades(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const P = WebGL2RenderingContext.prototype;
    const { enable, disable, blendFunc, clearColor, shaderSource } = P;
    const real = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, ...a: unknown[]) => unknown;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, o?: object) {
      const gl = real.call(this, kind, kind === 'webgl2' ? { ...o, antialias: false } : o);
      if (gl instanceof WebGL2RenderingContext) {
        enable.call(gl, gl.BLEND);
        blendFunc.call(gl, gl.ONE, gl.ONE);
      }
      return gl;
    } as typeof HTMLCanvasElement.prototype.getContext;
    P.disable = function (what) {
      if (what !== this.BLEND) disable.call(this, what);
    };
    P.blendFunc = P.blendFuncSeparate = P.blendEquation = P.blendEquationSeparate = () => {};
    P.clearColor = function () {
      clearColor.call(this, 0, 0, 0, 0);
    };
    P.shaderSource = function (shader, source) {
      shaderSource.call(this, shader, source.includes('pc_fragColor') ? source.replace(/\}\s*$/, 'pc_fragColor = vec4(1.0 / 255.0);\n}') : source);
    };
  });
}
