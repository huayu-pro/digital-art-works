import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
} from 'react';
import type { PlateImageBlendConfig, PlateStyleVariant } from '@/data/exhibition';
import type { AfterimageField } from '@/lib/afterimageField';
import { clamp } from '@/lib/math';
import {
  buildEdgeImprintBuffer,
  buildFogBuffer,
  getVariantAccentRgb,
  loadPlateImage,
  paintLivingShimmer,
  paintVariantBase,
  paintVariantPhotoBlend,
  type LoadedPlateImage,
} from '@/lib/plateArtworkEngine';

export type PlateImageStatus = 'procedural' | 'loading' | 'blended' | 'fallback';

export interface DarkroomRenderFrameParams {
  nowMs: number;
  hovered: boolean;
  cursorX: number;
  cursorY: number;
  fullExpand: number;
  imprintAlpha: number;
  /** 设计四：重曝叠影混合强度 [0..1] */
  doubleExposureAlpha?: number;
  parallaxX: number;
  parallaxY: number;
  allowShimmer: boolean;
  afterimage: AfterimageField;
}

export interface DarkroomPlateCanvasHandle {
  renderFrame: (params: DarkroomRenderFrameParams) => void;
  renderRestingFrame: (imprintAlpha: number, afterimage: AfterimageField) => void;
}

interface DarkroomPlateCanvasProps {
  variant: PlateStyleVariant;
  /** 设计四：与之发生重曝叠影共鸣的配对记忆纹理脉络 */
  pairedVariant?: PlateStyleVariant;
  imageUrl?: string;
  imageBlend?: PlateImageBlendConfig;
  /** 是否开启边缘水彩羽化 Alpha 消融（03 日光莫奈无边框水彩晕染专用） */
  edgeFeather?: boolean;
  className?: string;
  onImageStatusChange?: (status: PlateImageStatus) => void;
  /** 离屏底图重建（初始化、Resize 或真图加载完毕）后回调，驱动父组件立刻刷出静息或当前帧 */
  onBuffersReady?: () => void;
}

/**
 * 统一暗房多缓冲合成画布（DarkroomPlateCanvas）：
 * - 离屏维护 sharpBaseBuffer（DPR<=2）、fogBaseBuffer（DPR=1 预烘焙失焦雾层）、
 *   edgeImprintBuffer（一次性 Sobel 明暗轮廓微痕）与低分辨率 maskBuffer（轨迹残像遮罩）
 * - 渲染帧零内存分配，彻底消除双 Canvas 与实时 CSS blur(16px) 合成开销
 * - 兼容真实摄影素材 imageUrl 与程序化光学纹理多层混合显影，失败时零报错无缝回退程序化艺术画布
 */
export const DarkroomPlateCanvas = forwardRef<DarkroomPlateCanvasHandle, DarkroomPlateCanvasProps>(
  function DarkroomPlateCanvas(
    {
      variant,
      pairedVariant,
      imageUrl,
      imageBlend,
      edgeFeather = false,
      className = '',
      onImageStatusChange,
      onBuffersReady,
    },
    ref,
  ) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);

    const buffersRef = useRef<{
      cssW: number;
      cssH: number;
      dpr: number;
      sharpBase: HTMLCanvasElement | null;
      doubleExposureBase: HTMLCanvasElement | null;
      fogBase: HTMLCanvasElement | null;
      edgeImprint: HTMLCanvasElement | null;
      developedLayer: HTMLCanvasElement | null;
      maskCanvas: HTMLCanvasElement | null;
      heatCanvas: HTMLCanvasElement | null;
      heatEdgeBuffer: HTMLCanvasElement | null;
      shimmerOriginMs: number;
    }>({
      cssW: 0,
      cssH: 0,
      dpr: 1,
      sharpBase: null,
      doubleExposureBase: null,
      fogBase: null,
      edgeImprint: null,
      developedLayer: null,
      maskCanvas: null,
      heatCanvas: null,
      heatEdgeBuffer: null,
      shimmerOriginMs: performance.now(),
    });

    const loadedImageRef = useRef<LoadedPlateImage | null>(null);
    const onImageStatusRef = useRef(onImageStatusChange);
    const onBuffersReadyRef = useRef(onBuffersReady);
    onImageStatusRef.current = onImageStatusChange;
    onBuffersReadyRef.current = onBuffersReady;

    const blendStrength = imageBlend?.textureStrength;
    const blendGrade = imageBlend?.grade;
    const blendFocalX = imageBlend?.focalPoint?.x;
    const blendFocalY = imageBlend?.focalPoint?.y;

    const rebuildBuffers = useCallback(
      (force = false) => {
        const canvas = canvasRef.current;
        if (!canvas) return;

        const rect = canvas.getBoundingClientRect();
        const cssW = Math.max(Math.round(rect.width), 160);
        const cssH = Math.max(Math.round(rect.height), 160);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        const buf = buffersRef.current;
        if (
          !force &&
          buf.cssW === cssW &&
          buf.cssH === cssH &&
          buf.dpr === dpr &&
          buf.sharpBase &&
          buf.fogBase
        ) {
          return;
        }

        buf.cssW = cssW;
        buf.cssH = cssH;
        buf.dpr = dpr;

        const pxW = Math.round(cssW * dpr);
        const pxH = Math.round(cssH * dpr);
        if (canvas.width !== pxW || canvas.height !== pxH) {
          canvas.width = pxW;
          canvas.height = pxH;
        }

        // 1. 构建高清基画离屏缓冲（真图混合显影或纯程序化画作）
        const sharpBase = buf.sharpBase ?? document.createElement('canvas');
        sharpBase.width = pxW;
        sharpBase.height = pxH;
        const sharpCtx = sharpBase.getContext('2d');
        const loaded = loadedImageRef.current;
        const stableBlend: PlateImageBlendConfig | undefined =
          blendStrength !== undefined ||
          blendGrade !== undefined ||
          blendFocalX !== undefined ||
          blendFocalY !== undefined
            ? {
                textureStrength: blendStrength,
                grade: blendGrade,
                focalPoint:
                  blendFocalX !== undefined || blendFocalY !== undefined
                    ? { x: blendFocalX ?? 0.5, y: blendFocalY ?? 0.5 }
                    : undefined,
              }
            : undefined;
        if (sharpCtx) {
          sharpCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
          sharpCtx.clearRect(0, 0, cssW, cssH);
          if (loaded) {
            paintVariantPhotoBlend(sharpCtx, loaded.image, variant, cssW, cssH, stableBlend);
          } else {
            paintVariantBase(sharpCtx, variant, cssW, cssH);
          }
        }
        buf.sharpBase = sharpBase;

        // 1.5 设计四：离屏预烘焙配对记忆的「重曝叠影潜像层」（DPR=1，渲染帧零额外生成开销）
        const ghostVariant =
          pairedVariant ??
          (variant === 'brookelynn'
            ? 'is0film-digi'
            : variant === 'lopez-yao'
              ? 'tran-hinami'
              : variant === 'tran-hinami'
                ? 'lopez-yao'
                : 'brookelynn');
        const doubleExposureBase = buf.doubleExposureBase ?? document.createElement('canvas');
        doubleExposureBase.width = cssW;
        doubleExposureBase.height = cssH;
        const ghostCtx = doubleExposureBase.getContext('2d');
        if (ghostCtx) {
          ghostCtx.setTransform(1, 0, 0, 1, 0, 0);
          ghostCtx.clearRect(0, 0, cssW, cssH);
          paintVariantBase(ghostCtx, ghostVariant, cssW, cssH);
        }
        buf.doubleExposureBase = doubleExposureBase;

        // 2. 离屏预烘焙失焦封存雾层（DPR=1，省去每帧 CSS blur 合成开销）
        buf.fogBase = buildFogBuffer(sharpBase, cssW, cssH);

        // 3. 一次性 Sobel 明暗轮廓微痕缓冲（用于多次凝视不可逆微痕 0.08~0.14）
        buf.edgeImprint = buildEdgeImprintBuffer(sharpBase, loaded ? loaded.corsSafe : true);

        // 4. 预分配显影合成离屏画布（渲染帧零分配）
        const developedLayer = buf.developedLayer ?? document.createElement('canvas');
        developedLayer.width = pxW;
        developedLayer.height = pxH;
        buf.developedLayer = developedLayer;

        // 5. 低分辨率光迹遮罩缓冲（0.5x，长边封顶 320px，经 GPU 双线性放大天然柔化羽边）
        const maskScale = Math.min(0.5, 320 / Math.max(cssW, cssH, 1));
        const maskCanvas = buf.maskCanvas ?? document.createElement('canvas');
        maskCanvas.width = Math.max(64, Math.round(cssW * maskScale));
        maskCanvas.height = Math.max(64, Math.round(cssH * maskScale));
        buf.maskCanvas = maskCanvas;

        // 6. 凝视热力调制的轮廓微痕缓冲（与 edgeImprint 同低分辨率，开销极微）
        const heatEdgeBuffer = buf.heatEdgeBuffer ?? document.createElement('canvas');
        heatEdgeBuffer.width = buf.edgeImprint.width;
        heatEdgeBuffer.height = buf.edgeImprint.height;
        buf.heatEdgeBuffer = heatEdgeBuffer;

        if (!buf.heatCanvas) {
          buf.heatCanvas = document.createElement('canvas');
        }

        // 先画一帧纯净雾底，再通知父级叠入当前微痕/残像帧
        const ctx = canvas.getContext('2d');
        if (ctx && buf.fogBase) {
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.drawImage(buf.fogBase, 0, 0, pxW, pxH);
        }

        onBuffersReadyRef.current?.();
      },
      [variant, pairedVariant, blendStrength, blendGrade, blendFocalX, blendFocalY],
    );

    // 异步加载真实摄影素材 imageUrl（留空或失败时零报错无缝回退程序化艺术画布）
    useEffect(() => {
      const trimmed = imageUrl?.trim();
      if (!trimmed) {
        loadedImageRef.current = null;
        onImageStatusRef.current?.('procedural');
        rebuildBuffers(true);
        return;
      }

      const controller = new AbortController();
      onImageStatusRef.current?.('loading');

      void loadPlateImage(trimmed, controller.signal).then((result) => {
        if (controller.signal.aborted) return;
        if (result) {
          loadedImageRef.current = result;
          onImageStatusRef.current?.('blended');
        } else {
          loadedImageRef.current = null;
          onImageStatusRef.current?.('fallback');
        }
        rebuildBuffers(true);
      });

      return () => {
        controller.abort();
      };
    }, [imageUrl, rebuildBuffers]);

    // 容器尺寸监听与初始化重建（卸载时释放全部离屏位图缓存）
    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      rebuildBuffers(false);
      const ro = new ResizeObserver(() => rebuildBuffers(false));
      ro.observe(canvas);
      return () => {
        ro.disconnect();
      };
    }, [rebuildBuffers]);

    useEffect(() => {
      const buf = buffersRef.current;
      return () => {
        const offscreens = [
          buf.sharpBase,
          buf.doubleExposureBase,
          buf.fogBase,
          buf.edgeImprint,
          buf.developedLayer,
          buf.maskCanvas,
          buf.heatCanvas,
          buf.heatEdgeBuffer,
        ];
        offscreens.forEach((off) => {
          if (off) {
            off.width = 0;
            off.height = 0;
          }
        });
        buf.sharpBase = null;
        buf.doubleExposureBase = null;
        buf.fogBase = null;
        buf.edgeImprint = null;
        buf.developedLayer = null;
        buf.maskCanvas = null;
        buf.heatCanvas = null;
        buf.heatEdgeBuffer = null;
      };
    }, []);

    const applyWatercolorEdgeFeather = useCallback(
      (ctx: CanvasRenderingContext2D, pxW: number, pxH: number) => {
        if (!edgeFeather) return;
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalCompositeOperation = 'destination-in';
        const cx = pxW * 0.5;
        const cy = pxH * 0.5;
        const rx = pxW * 0.5;
        const ry = pxH * 0.5;
        ctx.translate(cx, cy);
        ctx.scale(1, ry / Math.max(rx, 1));
        const grad = ctx.createRadialGradient(0, 0, rx * 0.34, 0, 0, rx * 0.98);
        grad.addColorStop(0, 'rgba(0,0,0,1)');
        grad.addColorStop(0.58, 'rgba(0,0,0,0.94)');
        grad.addColorStop(0.82, 'rgba(0,0,0,0.42)');
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(-rx * 1.1, -rx * 1.1, rx * 2.2, rx * 2.2);
        ctx.restore();
      },
      [edgeFeather],
    );

    const drawImprintLayer = useCallback(
      (
        ctx: CanvasRenderingContext2D,
        pxW: number,
        pxH: number,
        imprintAlpha: number,
        afterimage: AfterimageField,
      ) => {
        const clampedAlpha = clamp(imprintAlpha, 0, 0.14);
        if (clampedAlpha <= 0.002) return;

        const buf = buffersRef.current;
        const { edgeImprint, heatCanvas, heatEdgeBuffer } = buf;
        if (!edgeImprint) return;

        // 第一遍：边缘与主体明暗轮廓基础潜影（权重 0.58，确保画幅边缘始终留有克制微痕）
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.imageSmoothingEnabled = true;
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = clampedAlpha * 0.58;
        ctx.drawImage(edgeImprint, 0, 0, pxW, pxH);
        ctx.restore();

        // 第二遍：受凝视热力格网调制的局部加深轮廓（权重 0.42，总和严格 <= imprintAlpha <= 0.14）
        if (heatCanvas && heatEdgeBuffer) {
          if (afterimage.isHeatDirty()) {
            afterimage.paintHeatMask(heatCanvas);
          }
          const hCtx = heatEdgeBuffer.getContext('2d');
          if (hCtx) {
            const ew = heatEdgeBuffer.width;
            const eh = heatEdgeBuffer.height;
            hCtx.setTransform(1, 0, 0, 1, 0, 0);
            hCtx.clearRect(0, 0, ew, eh);
            hCtx.globalCompositeOperation = 'source-over';
            hCtx.drawImage(edgeImprint, 0, 0, ew, eh);
            hCtx.globalCompositeOperation = 'destination-in';
            hCtx.imageSmoothingEnabled = true;
            hCtx.drawImage(heatCanvas, 0, 0, ew, eh);
            hCtx.globalCompositeOperation = 'source-over';

            ctx.save();
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.imageSmoothingEnabled = true;
            ctx.globalAlpha = clampedAlpha * 0.42;
            ctx.drawImage(heatEdgeBuffer, 0, 0, pxW, pxH);
            ctx.restore();
          }
        }
      },
      [],
    );

    const renderFrame = useCallback(
      (params: DarkroomRenderFrameParams) => {
        const canvas = canvasRef.current;
        const buf = buffersRef.current;
        if (!canvas || !buf.sharpBase || !buf.fogBase || !buf.developedLayer || !buf.maskCanvas) {
          return;
        }
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const { cssW, cssH, dpr, sharpBase, fogBase, developedLayer, maskCanvas } = buf;
        const pxW = canvas.width;
        const pxH = canvas.height;
        const {
          nowMs,
          hovered,
          cursorX,
          cursorY,
          fullExpand,
          imprintAlpha,
          doubleExposureAlpha = 0,
          parallaxX,
          parallaxY,
          allowShimmer,
          afterimage,
        } = params;

        const elapsedSec = (nowMs - buf.shimmerOriginMs) / 1000;
        const hasActiveMask =
          hovered || afterimage.hasActiveTrail() || fullExpand > 0.004 || doubleExposureAlpha > 0.01;

        // 1. 铺底：失焦封存雾层
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        if (fullExpand < 0.995) {
          ctx.drawImage(fogBase, 0, 0, pxW, pxH);
          // 2. 叠印：多次凝视不可逆明暗轮廓微痕（0.08 ~ 0.14）
          drawImprintLayer(ctx, pxW, pxH, imprintAlpha, afterimage);
        }

        if (!hasActiveMask) {
          applyWatercolorEdgeFeather(ctx, pxW, pxH);
          return;
        }

        // 微幅内景视差矩阵（1.032x 安全余量避免任何边缝露黑）
        const zoom = 1.032;
        const drawSharpWithParallax = (targetCtx: CanvasRenderingContext2D) => {
          const offsetX = (1 - zoom) * 0.5 * pxW + parallaxX * dpr;
          const offsetY = (1 - zoom) * 0.5 * pxH + parallaxY * dpr;
          targetCtx.setTransform(1, 0, 0, 1, 0, 0);
          targetCtx.drawImage(sharpBase, offsetX, offsetY, pxW * zoom, pxH * zoom);

          // 设计四：重曝叠影模式（Double Exposure Mode）——不同年份记忆在脑海中彼此渗透、发生半透明错位共鸣
          if (doubleExposureAlpha > 0.008 && buf.doubleExposureBase) {
            const ghostShiftX =
              (1 - zoom) * 0.5 * pxW - parallaxX * 1.45 * dpr + Math.sin(elapsedSec * 0.65) * 11 * dpr;
            const ghostShiftY =
              (1 - zoom) * 0.5 * pxH - parallaxY * 1.35 * dpr + Math.cos(elapsedSec * 0.52) * 8 * dpr;
            targetCtx.save();
            targetCtx.globalCompositeOperation = 'screen';
            targetCtx.globalAlpha = clamp(doubleExposureAlpha * 0.46, 0, 0.48);
            targetCtx.drawImage(
              buf.doubleExposureBase,
              ghostShiftX,
              ghostShiftY,
              pxW * zoom,
              pxH * zoom,
            );
            targetCtx.restore();
          }

          if (allowShimmer) {
            targetCtx.setTransform(dpr, 0, 0, dpr, parallaxX * dpr, parallaxY * dpr);
            paintLivingShimmer(targetCtx, variant, cssW, cssH, elapsedSec);
          }
        };

        // 3. 全幅展开快速通道
        if (fullExpand >= 0.995) {
          drawSharpWithParallax(ctx);
          applyWatercolorEdgeFeather(ctx, pxW, pxH);
          return;
        }

        // 4. 将当前活跃时间残像与实时光束渲染到低分辨率离屏遮罩
        const maskCtx = maskCanvas.getContext('2d');
        const devCtx = developedLayer.getContext('2d');
        if (!maskCtx || !devCtx) return;

        afterimage.renderMask(maskCtx, maskCanvas.width, maskCanvas.height, {
          nowMs,
          hovered,
          cursorX,
          cursorY,
          fullExpand,
        });

        // 5. 在离屏 developedLayer 内合成高清底图 + 活态光影，再以 destination-in 柔边裁切
        devCtx.setTransform(1, 0, 0, 1, 0, 0);
        devCtx.clearRect(0, 0, pxW, pxH);
        devCtx.globalCompositeOperation = 'source-over';
        drawSharpWithParallax(devCtx);

        devCtx.setTransform(1, 0, 0, 1, 0, 0);
        devCtx.globalCompositeOperation = 'destination-in';
        devCtx.imageSmoothingEnabled = true;
        devCtx.imageSmoothingQuality = 'high';
        devCtx.drawImage(maskCanvas, 0, 0, pxW, pxH);
        devCtx.globalCompositeOperation = 'source-over';

        // 6. 将显影结果覆回主画布，并叠加极克制的显影前沿暖晕
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalCompositeOperation = 'source-over';
        ctx.drawImage(developedLayer, 0, 0, pxW, pxH);

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        afterimage.renderFrontierGlow(ctx, cssW, cssH, {
          nowMs,
          hovered,
          cursorX,
          cursorY,
          fullExpand,
          accentRgb: getVariantAccentRgb(variant),
        });
        applyWatercolorEdgeFeather(ctx, pxW, pxH);
      },
      [applyWatercolorEdgeFeather, drawImprintLayer, variant],
    );

    const renderRestingFrame = useCallback(
      (imprintAlpha: number, afterimage: AfterimageField) => {
        const canvas = canvasRef.current;
        const buf = buffersRef.current;
        if (!canvas || !buf.fogBase) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(buf.fogBase, 0, 0, canvas.width, canvas.height);
        drawImprintLayer(ctx, canvas.width, canvas.height, imprintAlpha, afterimage);
        applyWatercolorEdgeFeather(ctx, canvas.width, canvas.height);
      },
      [applyWatercolorEdgeFeather, drawImprintLayer],
    );

    useImperativeHandle(
      ref,
      () => ({
        renderFrame,
        renderRestingFrame,
      }),
      [renderFrame, renderRestingFrame],
    );

    return (
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className={`block h-full w-full ${className}`}
      />
    );
  },
);
