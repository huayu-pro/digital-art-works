(function (global) {
  'use strict';

  var SOMNUS = global.SOMNUS;
  if (!SOMNUS) {
    return;
  }

  var canvas = null;
  var overlayCanvasEl = null;
  var gl = null;
  var vao = null;
  var EMPTY_OBJ = Object.freeze({});

  var fluidProgram = null;
  var fogProgram = null;
  var worldProgram = null;
  var darkroomProgram = null;

  var fluidUniforms = {};
  var fogUniforms = {};
  var worldUniforms = {};
  var darkroomUniforms = {};

  var sceneFBO = null;
  var sceneTex = null;
  var sceneFboFormatLabel = 'NONE';
  var fboWidth = 0;
  var fboHeight = 0;

  var fluidFBOs = [null, null];
  var fluidTexs = [null, null];
  var fluidReadIdx = 0;
  var fluidFboFormatLabel = 'NONE';
  var fluidWidth = 0;
  var fluidHeight = 0;

  var fogFBOs = [null, null];
  var fogTexs = [null, null];
  var fogReadIdx = 0;
  var fogFboFormatLabel = 'NONE';
  var fogWidth = 0;
  var fogHeight = 0;

  var dummyGlyphTex = null;
  var dummyFluidTex = null;
  var dummyFogTex = null;
  var activeGlyphTex = null;
  var activeFluidTex = null;
  var activeFogTex = null;

  var rippleUniformData = new Float32Array(48);
  var prevPointerX = 0.5;
  var prevPointerY = 0.5;
  var hasPrevPointer = false;

  var rafId = 0;
  var running = false;
  var lastTs = 0;
  var contextLost = false;
  var boundEvents = false;

  var MAX_SCENE_PIXELS = 1850000;

  // Stage 16: Zero-jank Adaptive 60fps Quality Governor (EMA frame time, ignores visibilitychange spikes)
  var AdaptiveQualityGovernor = {
    avgFrameMs: 16.6,
    lowFpsTimer: 0,
    highFpsTimer: 0,
    ignoreNextFrames: 4,
    qualityTier: 0, // 0: 1.00x / 12 steps, 1: 0.82x / 8 steps, 2: 0.68x / 8 steps
    sceneScale: 1.0,
    volumetricSteps: 12,
    volumetricStepsSmooth: 12.0,
    isSoftware: false,
    TIERS: [
      { scale: 1.00, volSteps: 12 },
      { scale: 0.82, volSteps: 8 },
      { scale: 0.68, volSteps: 8 }
    ],
    resetOnVisibility: function () {
      this.ignoreNextFrames = 4;
      this.lowFpsTimer = 0;
      this.highFpsTimer = 0;
    },
    configureSoftware: function (softwareFlag) {
      this.isSoftware = !!softwareFlag;
      if (this.isSoftware) {
        this.qualityTier = 2;
        this.sceneScale = 0.68;
        this.volumetricSteps = 8;
        this.volumetricStepsSmooth = 8.0;
      }
    },
    applyTier: function (nextTier) {
      var clamped = nextTier < 0 ? 0 : (nextTier > 2 ? 2 : nextTier);
      if (clamped === this.qualityTier && this.sceneScale === this.TIERS[clamped].scale) {
        return;
      }
      this.qualityTier = clamped;
      var spec = this.TIERS[clamped];
      this.sceneScale = spec.scale;
      this.volumetricSteps = spec.volSteps;
      this.ignoreNextFrames = 3;

      if (gl && !contextLost && SOMNUS.state.width > 0 && SOMNUS.state.height > 0) {
        var fboW = Math.max(1, Math.floor(SOMNUS.state.width * this.sceneScale));
        var fboH = Math.max(1, Math.floor(SOMNUS.state.height * this.sceneScale));
        var totalPx = fboW * fboH;
        if (totalPx > MAX_SCENE_PIXELS) {
          var budgetMul = Math.sqrt(MAX_SCENE_PIXELS / totalPx);
          fboW = Math.max(1, Math.floor(fboW * budgetMul));
          fboH = Math.max(1, Math.floor(fboH * budgetMul));
        }
        ensureSceneFBO(fboW, fboH);
      }
    },
    sample: function (rawDtSec) {
      var safeDt = SOMNUS.MATH.clamp(rawDtSec, 0.001, 0.05);
      this.volumetricStepsSmooth = SOMNUS.MATH.damp(this.volumetricStepsSmooth, this.volumetricSteps, 3.2, safeDt);

      if (this.ignoreNextFrames > 0) {
        this.ignoreNextFrames -= 1;
        return;
      }
      var ms = SOMNUS.MATH.clamp(rawDtSec * 1000, 4.0, 80.0);
      this.avgFrameMs = this.avgFrameMs * 0.92 + ms * 0.08;

      if (this.isSoftware) {
        return;
      }

      // < 48fps (avgFrameMs > 20.833ms) sustained for 1.8s -> silently step down (0.82x -> 0.68x, 12 -> 8 vol steps)
      if (this.avgFrameMs > 20.833) {
        this.lowFpsTimer += rawDtSec;
        this.highFpsTimer = 0;
        if (this.lowFpsTimer >= 1.8) {
          this.lowFpsTimer = 0;
          if (this.qualityTier < 2) {
            this.applyTier(this.qualityTier + 1);
          }
        }
      } else if (this.avgFrameMs <= 17.241 && this.qualityTier > 0) {
        // >= 58fps sustained for 3.5s -> smoothly recover full quality
        this.highFpsTimer += rawDtSec;
        this.lowFpsTimer = 0;
        if (this.highFpsTimer >= 3.5) {
          this.highFpsTimer = 0;
          this.applyTier(this.qualityTier - 1);
        }
      } else {
        this.lowFpsTimer = Math.max(0, this.lowFpsTimer - rawDtSec * 0.65);
        this.highFpsTimer = Math.max(0, this.highFpsTimer - rawDtSec * 0.55);
      }
    }
  };

  function formatShaderLog(source, log) {
    if (!log) {
      return '';
    }
    var lines = source.split('\n');
    var firstErr = /ERROR:\s*\d+:(\d+)/.exec(log);
    if (!firstErr) {
      return log;
    }
    var lineNo = Math.max(1, parseInt(firstErr[1], 10));
    var from = Math.max(1, lineNo - 2);
    var to = Math.min(lines.length, lineNo + 2);
    var snippet = [];
    for (var i = from; i <= to; i++) {
      snippet.push(i + ': ' + lines[i - 1]);
    }
    return log + '\n' + snippet.join('\n');
  }

  function compileShader(type, source, label) {
    var shader = gl.createShader(type);
    if (!shader) {
      return null;
    }
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      var info = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      if (global.console && typeof global.console.error === 'function') {
        global.console.error('[SOMNUS:STAGE2] Shader compile error (' + label + '):\n' + formatShaderLog(source, info));
      }
      return null;
    }
    return shader;
  }

  function buildProgram(vertSrc, fragSrc, label) {
    var vs = compileShader(gl.VERTEX_SHADER, vertSrc, label + ':VS');
    var fs = compileShader(gl.FRAGMENT_SHADER, fragSrc, label + ':FS');
    if (!vs || !fs) {
      if (vs) {
        gl.deleteShader(vs);
      }
      if (fs) {
        gl.deleteShader(fs);
      }
      return null;
    }
    var prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      var info = gl.getProgramInfoLog(prog);
      gl.deleteProgram(prog);
      if (global.console && typeof global.console.error === 'function') {
        global.console.error('[SOMNUS:STAGE2] Program link error (' + label + '):', info);
      }
      return null;
    }
    return prog;
  }

  function cacheFluidUniforms(prog) {
    return {
      prevFluid: gl.getUniformLocation(prog, 'u_prevFluid'),
      glyphField: gl.getUniformLocation(prog, 'u_glyphField'),
      texelSize: gl.getUniformLocation(prog, 'u_texelSize'),
      resolution: gl.getUniformLocation(prog, 'u_resolution'),
      time: gl.getUniformLocation(prog, 'u_time'),
      dt: gl.getUniformLocation(prog, 'u_dt'),
      breath: gl.getUniformLocation(prog, 'u_breath'),
      heartbeat: gl.getUniformLocation(prog, 'u_heartbeat'),
      heartbeatGlow: gl.getUniformLocation(prog, 'u_heartbeatGlow'),
      madness: gl.getUniformLocation(prog, 'u_madness'),
      eyelidOpen: gl.getUniformLocation(prog, 'u_eyelidOpen'),
      eyelidPast: gl.getUniformLocation(prog, 'u_eyelidPast'),
      glyphReveal: gl.getUniformLocation(prog, 'u_glyphReveal'),
      mirrorReveal: gl.getUniformLocation(prog, 'u_mirrorReveal'),
      warningBlend: gl.getUniformLocation(prog, 'u_warningBlend'),
      dualGlyphMix: gl.getUniformLocation(prog, 'u_dualGlyphMix'),
      glyphPoetics: gl.getUniformLocation(prog, 'u_glyphPoetics'),
      schism: gl.getUniformLocation(prog, 'u_schism'),
      seamX: gl.getUniformLocation(prog, 'u_seamX'),
      touchBurst: gl.getUniformLocation(prog, 'u_touchBurst'),
      touchY: gl.getUniformLocation(prog, 'u_touchY'),
      pointer: gl.getUniformLocation(prog, 'u_pointer'),
      prevPointer: gl.getUniformLocation(prog, 'u_prevPointer'),
      pointerVel: gl.getUniformLocation(prog, 'u_pointerVel'),
      pointerSpeed: gl.getUniformLocation(prog, 'u_pointerSpeed'),
      pointerDown: gl.getUniformLocation(prog, 'u_pointerDown'),
      doppelgangerPos: gl.getUniformLocation(prog, 'u_doppelgangerPos'),
      prevDoppelgangerPos: gl.getUniformLocation(prog, 'u_prevDoppelgangerPos'),
      doppelgangerVel: gl.getUniformLocation(prog, 'u_doppelgangerVel'),
      doppelgangerFluid: gl.getUniformLocation(prog, 'u_doppelgangerFluid'),
      gaze: gl.getUniformLocation(prog, 'u_gaze'),
      vortexPos: gl.getUniformLocation(prog, 'u_vortexPos'),
      vortexStrength: gl.getUniformLocation(prog, 'u_vortexStrength'),
      vortexDir: gl.getUniformLocation(prog, 'u_vortexDir'),
      burnBoost: gl.getUniformLocation(prog, 'u_burnBoost'),
      openingBurn: gl.getUniformLocation(prog, 'u_openingBurn'),
      faLight: gl.getUniformLocation(prog, 'u_faLight'),
      faTextBurn: gl.getUniformLocation(prog, 'u_faTextBurn'),
      aphasiaPos: gl.getUniformLocation(prog, 'u_aphasiaPos'),
      aphasiaBurst: gl.getUniformLocation(prog, 'u_aphasiaBurst'),
      relicPos: gl.getUniformLocation(prog, 'u_relicPos'),
      relicVel: gl.getUniformLocation(prog, 'u_relicVel'),
      relicPull: gl.getUniformLocation(prog, 'u_relicPull'),
      quietFloor: gl.getUniformLocation(prog, 'u_quietFloor'),
      moonTear: gl.getUniformLocation(prog, 'u_moonTear'),
      ripples: gl.getUniformLocation(prog, 'u_ripples[0]')
    };
  }

  function cacheWorldUniforms(prog) {
    return {
      time: gl.getUniformLocation(prog, 'u_time'),
      resolution: gl.getUniformLocation(prog, 'u_resolution'),
      breath: gl.getUniformLocation(prog, 'u_breath'),
      heartbeat: gl.getUniformLocation(prog, 'u_heartbeat'),
      heartbeatGlow: gl.getUniformLocation(prog, 'u_heartbeatGlow'),
      madness: gl.getUniformLocation(prog, 'u_madness'),
      dreamDepth: gl.getUniformLocation(prog, 'u_dreamDepth'),
      dreamLayer: gl.getUniformLocation(prog, 'u_dreamLayer'),
      pointer: gl.getUniformLocation(prog, 'u_pointer'),
      gaze: gl.getUniformLocation(prog, 'u_gaze'),
      dollyZoom: gl.getUniformLocation(prog, 'u_dollyZoom'),
      cameraRoll: gl.getUniformLocation(prog, 'u_cameraRoll'),
      cameraYaw: gl.getUniformLocation(prog, 'u_cameraYaw'),
      cameraPitch: gl.getUniformLocation(prog, 'u_cameraPitch'),
      bodySway: gl.getUniformLocation(prog, 'u_bodySway'),
      moonTear: gl.getUniformLocation(prog, 'u_moonTear'),
      causticSharp: gl.getUniformLocation(prog, 'u_causticSharp'),
      vortexPos: gl.getUniformLocation(prog, 'u_vortexPos'),
      vortexStrength: gl.getUniformLocation(prog, 'u_vortexStrength'),
      vortexDir: gl.getUniformLocation(prog, 'u_vortexDir'),
      faLight: gl.getUniformLocation(prog, 'u_faLight'),
      faTextBurn: gl.getUniformLocation(prog, 'u_faTextBurn'),
      ripples: gl.getUniformLocation(prog, 'u_ripples[0]'),
      glyphField: gl.getUniformLocation(prog, 'u_glyphField'),
      fluidFBO: gl.getUniformLocation(prog, 'u_fluidFBO'),
      fogFBO: gl.getUniformLocation(prog, 'u_fogFBO'),
      submersion: gl.getUniformLocation(prog, 'u_submersion'),
      sceneIsHDR: gl.getUniformLocation(prog, 'u_sceneIsHDR'),
      glyphTexel: gl.getUniformLocation(prog, 'u_glyphTexel'),
      glyphReveal: gl.getUniformLocation(prog, 'u_glyphReveal'),
      mirrorReveal: gl.getUniformLocation(prog, 'u_mirrorReveal'),
      warningBlend: gl.getUniformLocation(prog, 'u_warningBlend'),
      dualGlyphMix: gl.getUniformLocation(prog, 'u_dualGlyphMix'),
      glyphPoetics: gl.getUniformLocation(prog, 'u_glyphPoetics'),
      fluidMix: gl.getUniformLocation(prog, 'u_fluidMix'),
      tabReturnShock: gl.getUniformLocation(prog, 'u_tabReturnShock'),
      quietFloor: gl.getUniformLocation(prog, 'u_quietFloor'),
      quietShatter: gl.getUniformLocation(prog, 'u_quietShatter'),
      tankTilt: gl.getUniformLocation(prog, 'u_tankTilt'),
      realMoonPhase: gl.getUniformLocation(prog, 'u_realMoonPhase'),
      circadianNight: gl.getUniformLocation(prog, 'u_circadianNight'),
      volumetricSteps: gl.getUniformLocation(prog, 'u_volumetricSteps'),
      visualWeights: gl.getUniformLocation(prog, 'u_visualWeights'),
      schism: gl.getUniformLocation(prog, 'u_schism'),
      seamX: gl.getUniformLocation(prog, 'u_seamX'),
      touchBurst: gl.getUniformLocation(prog, 'u_touchBurst'),
      touchCharge: gl.getUniformLocation(prog, 'u_touchCharge'),
      timePast: gl.getUniformLocation(prog, 'u_timePast'),
      breathPast: gl.getUniformLocation(prog, 'u_breathPast'),
      eyelidPast: gl.getUniformLocation(prog, 'u_eyelidPast'),
      heartbeatPast: gl.getUniformLocation(prog, 'u_heartbeatPast'),
      heartbeatGlowPast: gl.getUniformLocation(prog, 'u_heartbeatGlowPast'),
      cursorPast: gl.getUniformLocation(prog, 'u_cursorPast'),
      gazePast: gl.getUniformLocation(prog, 'u_gazePast'),
      camRollPast: gl.getUniformLocation(prog, 'u_camRollPast'),
      camYawPast: gl.getUniformLocation(prog, 'u_camYawPast'),
      camPitchPast: gl.getUniformLocation(prog, 'u_camPitchPast'),
      dollyPast: gl.getUniformLocation(prog, 'u_dollyPast'),
      doppelgangerPos: gl.getUniformLocation(prog, 'u_doppelgangerPos')
    };
  }

  function cachePostUniforms(prog) {
    return {
      sceneTex: gl.getUniformLocation(prog, 'u_sceneTex'),
      fluidFBO: gl.getUniformLocation(prog, 'u_fluidFBO'),
      glyphField: gl.getUniformLocation(prog, 'u_glyphField'),
      resolution: gl.getUniformLocation(prog, 'u_resolution'),
      time: gl.getUniformLocation(prog, 'u_time'),
      timePast: gl.getUniformLocation(prog, 'u_timePast'),
      eyelidOpen: gl.getUniformLocation(prog, 'u_eyelidOpen'),
      eyelidPast: gl.getUniformLocation(prog, 'u_eyelidPast'),
      eyelidBloodshot: gl.getUniformLocation(prog, 'u_eyelidBloodshot'),
      eyelidTearTension: gl.getUniformLocation(prog, 'u_eyelidTearTension'),
      heartbeat: gl.getUniformLocation(prog, 'u_heartbeat'),
      heartbeatPast: gl.getUniformLocation(prog, 'u_heartbeatPast'),
      heartbeatGlow: gl.getUniformLocation(prog, 'u_heartbeatGlow'),
      heartbeatGlowPast: gl.getUniformLocation(prog, 'u_heartbeatGlowPast'),
      madness: gl.getUniformLocation(prog, 'u_madness'),
      glyphReveal: gl.getUniformLocation(prog, 'u_glyphReveal'),
      mirrorReveal: gl.getUniformLocation(prog, 'u_mirrorReveal'),
      dualGlyphMix: gl.getUniformLocation(prog, 'u_dualGlyphMix'),
      warningBlend: gl.getUniformLocation(prog, 'u_warningBlend'),
      faLight: gl.getUniformLocation(prog, 'u_faLight'),
      faCrack: gl.getUniformLocation(prog, 'u_faCrack'),
      faTextBurn: gl.getUniformLocation(prog, 'u_faTextBurn'),
      flashback: gl.getUniformLocation(prog, 'u_flashback'),
      flashbackPupil: gl.getUniformLocation(prog, 'u_flashbackPupil'),
      flashbackSeed: gl.getUniformLocation(prog, 'u_flashbackSeed'),
      phosphene: gl.getUniformLocation(prog, 'u_phosphene'),
      eyelidTremor: gl.getUniformLocation(prog, 'u_eyelidTremor'),
      resetSwallow: gl.getUniformLocation(prog, 'u_resetSwallow'),
      tabReturnShock: gl.getUniformLocation(prog, 'u_tabReturnShock'),
      schism: gl.getUniformLocation(prog, 'u_schism'),
      seamX: gl.getUniformLocation(prog, 'u_seamX'),
      touchBurst: gl.getUniformLocation(prog, 'u_touchBurst'),
      touchCharge: gl.getUniformLocation(prog, 'u_touchCharge'),
      touchY: gl.getUniformLocation(prog, 'u_touchY'),
      fogFBO: gl.getUniformLocation(prog, 'u_fogFBO'),
      fogTexelSize: gl.getUniformLocation(prog, 'u_fogTexelSize'),
      submersion: gl.getUniformLocation(prog, 'u_submersion'),
      oxygen: gl.getUniformLocation(prog, 'u_oxygen'),
      holdingBreath: gl.getUniformLocation(prog, 'u_holdingBreath'),
      quietFloor: gl.getUniformLocation(prog, 'u_quietFloor'),
      quietShatter: gl.getUniformLocation(prog, 'u_quietShatter'),
      tankTilt: gl.getUniformLocation(prog, 'u_tankTilt'),
      realMoonPhase: gl.getUniformLocation(prog, 'u_realMoonPhase'),
      circadianNight: gl.getUniformLocation(prog, 'u_circadianNight'),
      tankSqueeze: gl.getUniformLocation(prog, 'u_tankSqueeze'),
      shutterFlash: gl.getUniformLocation(prog, 'u_shutterFlash'),
      focusDepth: gl.getUniformLocation(prog, 'u_focusDepth'),
      irisExposure: gl.getUniformLocation(prog, 'u_irisExposure'),
      purkinjeFactor: gl.getUniformLocation(prog, 'u_purkinjeFactor'),
      sceneIsHDR: gl.getUniformLocation(prog, 'u_sceneIsHDR'),
      palmThermal: gl.getUniformLocation(prog, 'u_palmThermal'),
      bodyWarmth: gl.getUniformLocation(prog, 'u_bodyWarmth'),
      visualWeights: gl.getUniformLocation(prog, 'u_visualWeights')
    };
  }

  function cacheFogUniforms(prog) {
    return {
      prevFog: gl.getUniformLocation(prog, 'u_prevFog'),
      texelSize: gl.getUniformLocation(prog, 'u_texelSize'),
      resolution: gl.getUniformLocation(prog, 'u_resolution'),
      time: gl.getUniformLocation(prog, 'u_time'),
      dt: gl.getUniformLocation(prog, 'u_dt'),
      breathPhase: gl.getUniformLocation(prog, 'u_breathPhase'),
      breathVelocity: gl.getUniformLocation(prog, 'u_breathVelocity'),
      madness: gl.getUniformLocation(prog, 'u_madness'),
      submersion: gl.getUniformLocation(prog, 'u_submersion'),
      tankTilt: gl.getUniformLocation(prog, 'u_tankTilt'),
      surfaceDropletSurge: gl.getUniformLocation(prog, 'u_surfaceDropletSurge'),
      maxFog: gl.getUniformLocation(prog, 'u_maxFog'),
      openingFogWave: gl.getUniformLocation(prog, 'u_openingFogWave'),
      pointer: gl.getUniformLocation(prog, 'u_pointer'),
      prevPointer: gl.getUniformLocation(prog, 'u_prevPointer'),
      pointerSpeed: gl.getUniformLocation(prog, 'u_pointerSpeed'),
      pointerDown: gl.getUniformLocation(prog, 'u_pointerDown'),
      pointerActive: gl.getUniformLocation(prog, 'u_pointerActive'),
      palmThermal: gl.getUniformLocation(prog, 'u_palmThermal'),
      lanternHeat: gl.getUniformLocation(prog, 'u_lanternHeat')
    };
  }

  function createZero1x1Texture() {
    var tex = gl.createTexture();
    if (!tex) {
      return null;
    }
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      1,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array([0, 0, 0, 0])
    );
    gl.bindTexture(gl.TEXTURE_2D, null);
    return tex;
  }

  function resolvePreferredFormat() {
    var gpu = SOMNUS.state.gpu;
    if (gpu.fboStrategy === 'RGBA16F' && typeof gl.RGBA16F === 'number' && typeof gl.HALF_FLOAT === 'number') {
      return {
        label: 'RGBA16F',
        internalFormat: gl.RGBA16F,
        format: gl.RGBA,
        type: gl.HALF_FLOAT,
        filter: gl.LINEAR
      };
    }
    if (gpu.fboStrategy === 'RGBA32F' && gpu.extTextureFloatLinear && typeof gl.RGBA32F === 'number' && typeof gl.FLOAT === 'number') {
      return {
        label: 'RGBA32F',
        internalFormat: gl.RGBA32F,
        format: gl.RGBA,
        type: gl.FLOAT,
        filter: gl.LINEAR
      };
    }
    return {
      label: 'RGBA8',
      internalFormat: gl.RGBA8,
      format: gl.RGBA,
      type: gl.UNSIGNED_BYTE,
      filter: gl.LINEAR
    };
  }

  function createColorTarget(w, h, preferredFmt) {
    var attempts = [preferredFmt];
    if (preferredFmt.label !== 'RGBA8') {
      attempts.push({
        label: 'RGBA8',
        internalFormat: gl.RGBA8,
        format: gl.RGBA,
        type: gl.UNSIGNED_BYTE,
        filter: gl.LINEAR
      });
    }

    for (var i = 0; i < attempts.length; i++) {
      var fmt = attempts[i];
      var tex = gl.createTexture();
      var fbo = gl.createFramebuffer();
      if (!tex || !fbo) {
        if (tex) {
          gl.deleteTexture(tex);
        }
        if (fbo) {
          gl.deleteFramebuffer(fbo);
        }
        continue;
      }

      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, fmt.filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, fmt.filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, fmt.internalFormat, w, h, 0, fmt.format, fmt.type, null);

      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      var status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);

      if (status === gl.FRAMEBUFFER_COMPLETE) {
        gl.viewport(0, 0, w, h);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.bindTexture(gl.TEXTURE_2D, null);
        return { fbo: fbo, tex: tex, label: fmt.label };
      }

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.deleteFramebuffer(fbo);
      gl.deleteTexture(tex);
    }

    return null;
  }

  function destroySceneFBO() {
    if (!gl) {
      return;
    }
    if (sceneFBO) {
      gl.deleteFramebuffer(sceneFBO);
      sceneFBO = null;
    }
    if (sceneTex) {
      gl.deleteTexture(sceneTex);
      sceneTex = null;
    }
    fboWidth = 0;
    fboHeight = 0;
  }

  function destroyFluidFBOs() {
    if (gl) {
      for (var i = 0; i < 2; i++) {
        if (fluidFBOs[i]) {
          gl.deleteFramebuffer(fluidFBOs[i]);
          fluidFBOs[i] = null;
        }
        if (fluidTexs[i]) {
          gl.deleteTexture(fluidTexs[i]);
          fluidTexs[i] = null;
        }
      }
    } else {
      fluidFBOs[0] = null;
      fluidFBOs[1] = null;
      fluidTexs[0] = null;
      fluidTexs[1] = null;
    }
    activeFluidTex = null;
    fluidReadIdx = 0;
    fluidWidth = 0;
    fluidHeight = 0;
    fluidFboFormatLabel = 'NONE';
  }

  function ensureSceneFBO(w, h) {
    if (!gl || contextLost || w <= 0 || h <= 0) {
      return false;
    }
    if (sceneFBO && sceneTex && fboWidth === w && fboHeight === h) {
      return true;
    }
    destroySceneFBO();

    var target = createColorTarget(w, h, resolvePreferredFormat());
    if (!target) {
      return false;
    }
    sceneFBO = target.fbo;
    sceneTex = target.tex;
    sceneFboFormatLabel = target.label;
    fboWidth = w;
    fboHeight = h;
    return true;
  }

  function ensureFluidFBOs(w, h) {
    if (!gl || contextLost || w <= 0 || h <= 0) {
      return false;
    }
    if (fluidFBOs[0] && fluidFBOs[1] && fluidWidth === w && fluidHeight === h) {
      return true;
    }
    destroyFluidFBOs();

    var fmt = resolvePreferredFormat();
    var targetA = createColorTarget(w, h, fmt);
    if (!targetA) {
      return false;
    }
    var targetB = createColorTarget(w, h, targetA.label === 'RGBA8'
      ? { label: 'RGBA8', internalFormat: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, filter: gl.LINEAR }
      : fmt);
    if (!targetB) {
      gl.deleteFramebuffer(targetA.fbo);
      gl.deleteTexture(targetA.tex);
      return false;
    }

    fluidFBOs[0] = targetA.fbo;
    fluidTexs[0] = targetA.tex;
    fluidFBOs[1] = targetB.fbo;
    fluidTexs[1] = targetB.tex;
    fluidReadIdx = 0;
    activeFluidTex = fluidTexs[0];
    fluidWidth = w;
    fluidHeight = h;
    fluidFboFormatLabel = targetA.label;
    return true;
  }

  function destroyFogFBOs() {
    if (gl) {
      for (var i = 0; i < 2; i++) {
        if (fogFBOs[i]) {
          gl.deleteFramebuffer(fogFBOs[i]);
          fogFBOs[i] = null;
        }
        if (fogTexs[i]) {
          gl.deleteTexture(fogTexs[i]);
          fogTexs[i] = null;
        }
      }
    } else {
      fogFBOs[0] = null;
      fogFBOs[1] = null;
      fogTexs[0] = null;
      fogTexs[1] = null;
    }
    activeFogTex = null;
    fogReadIdx = 0;
    fogWidth = 0;
    fogHeight = 0;
    fogFboFormatLabel = 'NONE';
  }

  function ensureFogFBOs(w, h) {
    if (!gl || contextLost || w <= 0 || h <= 0) {
      return false;
    }
    if (fogFBOs[0] && fogFBOs[1] && fogWidth === w && fogHeight === h) {
      return true;
    }
    destroyFogFBOs();

    var fmt = resolvePreferredFormat();
    var targetA = createColorTarget(w, h, fmt);
    if (!targetA) {
      return false;
    }
    var targetB = createColorTarget(w, h, targetA.label === 'RGBA8'
      ? { label: 'RGBA8', internalFormat: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, filter: gl.LINEAR }
      : fmt);
    if (!targetB) {
      gl.deleteFramebuffer(targetA.fbo);
      gl.deleteTexture(targetA.tex);
      return false;
    }

    fogFBOs[0] = targetA.fbo;
    fogTexs[0] = targetA.tex;
    fogFBOs[1] = targetB.fbo;
    fogTexs[1] = targetB.tex;
    fogReadIdx = 0;
    activeFogTex = fogTexs[0];
    fogWidth = w;
    fogHeight = h;
    fogFboFormatLabel = targetA.label;
    return true;
  }

  function clearFluid() {
    if (!gl || contextLost || !fluidFBOs[0] || !fluidFBOs[1]) {
      return;
    }
    gl.viewport(0, 0, fluidWidth, fluidHeight);
    gl.clearColor(0, 0, 0, 0);
    for (var i = 0; i < 2; i++) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fluidFBOs[i]);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  function clearFog() {
    if (!gl || contextLost || !fogFBOs[0] || !fogFBOs[1]) {
      return;
    }
    gl.viewport(0, 0, fogWidth, fogHeight);
    gl.clearColor(0, 0, 0, 0);
    for (var i = 0; i < 2; i++) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fogFBOs[i]);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  function buildPipeline() {
    if (!gl || !SOMNUS.shadersWorld) {
      return false;
    }
    var sf = SOMNUS.shadersFluid;
    var sw = SOMNUS.shadersWorld;

    if (sf && sf.VERT_SRC && sf.FLUID_FRAG_SRC) {
      fluidProgram = buildProgram(sf.VERT_SRC, sf.FLUID_FRAG_SRC, 'FLUID');
      if (fluidProgram) {
        fluidUniforms = cacheFluidUniforms(fluidProgram);
      }
    }
    if (sf && sf.VERT_SRC && sf.FOG_FRAG_SRC) {
      fogProgram = buildProgram(sf.VERT_SRC, sf.FOG_FRAG_SRC, 'FOG');
      if (fogProgram) {
        fogUniforms = cacheFogUniforms(fogProgram);
      }
    }

    var worldSrc = sw.worldFrag || sw.WORLD_FRAG_SRC;
    var darkroomSrc = sw.darkroomFrag || sw.DARKROOM_FRAG_SRC || sw.POST_FRAG_SRC;
    worldProgram = buildProgram(sw.VERT_SRC, worldSrc, 'WORLD');
    darkroomProgram = buildProgram(sw.VERT_SRC, darkroomSrc, 'DARKROOM');
    if (!worldProgram || !darkroomProgram) {
      return false;
    }

    worldUniforms = cacheWorldUniforms(worldProgram);
    darkroomUniforms = cachePostUniforms(darkroomProgram);
    vao = gl.createVertexArray();
    dummyGlyphTex = createZero1x1Texture();
    dummyFluidTex = createZero1x1Texture();
    dummyFogTex = createZero1x1Texture();
    return true;
  }

  function resize() {
    if (!canvas) {
      return;
    }
    var maxDpr = typeof SOMNUS.computeMaxDpr === 'function' ? SOMNUS.computeMaxDpr() : (SOMNUS.state.maxDpr || 1.75);
    SOMNUS.state.maxDpr = maxDpr;
    var rawDpr = typeof global.devicePixelRatio === 'number' && global.devicePixelRatio > 0
      ? global.devicePixelRatio
      : 1;
    var dpr = Math.min(rawDpr, maxDpr);
    var cssW = Math.max(1, global.innerWidth || canvas.clientWidth || 1);
    var cssH = Math.max(1, global.innerHeight || canvas.clientHeight || 1);
    var pxW = Math.max(1, Math.floor(cssW * dpr));
    var pxH = Math.max(1, Math.floor(cssH * dpr));

    if (canvas.width !== pxW || canvas.height !== pxH) {
      canvas.width = pxW;
      canvas.height = pxH;
    }

    SOMNUS.state.width = pxW;
    SOMNUS.state.height = pxH;
    SOMNUS.state.dpr = dpr;

    if (gl && !contextLost) {
      gl.viewport(0, 0, pxW, pxH);
      var rendererStr = (SOMNUS.state.gpu && SOMNUS.state.gpu.renderer) ? SOMNUS.state.gpu.renderer : '';
      var isSoftware = /swiftshader|llvmpipe|software|mesa/i.test(rendererStr);
      AdaptiveQualityGovernor.configureSoftware(isSoftware);
      AdaptiveQualityGovernor.resetOnVisibility();

      var targetScale = AdaptiveQualityGovernor.sceneScale;
      var fboW = Math.max(1, Math.floor(pxW * targetScale));
      var fboH = Math.max(1, Math.floor(pxH * targetScale));
      var totalPx = fboW * fboH;
      if (totalPx > MAX_SCENE_PIXELS) {
        var budgetMul = Math.sqrt(MAX_SCENE_PIXELS / totalPx);
        fboW = Math.max(1, Math.floor(fboW * budgetMul));
        fboH = Math.max(1, Math.floor(fboH * budgetMul));
      }
      ensureSceneFBO(fboW, fboH);

      var fluidScale = isSoftware ? 0.30 : 0.46;
      var maxFluidW = isSoftware ? 384 : 640;
      var maxFluidH = isSoftware ? 256 : 420;
      var flW = SOMNUS.MATH.clamp(Math.floor(pxW * fluidScale), 192, maxFluidW);
      var flH = SOMNUS.MATH.clamp(Math.floor(pxH * fluidScale), 128, maxFluidH);
      ensureFluidFBOs(flW, flH);

      var fogScale = isSoftware ? 0.36 : 0.50;
      var fogW = Math.max(192, Math.floor(pxW * fogScale));
      var fogH = Math.max(128, Math.floor(pxH * fogScale));
      ensureFogFBOs(fogW, fogH);
    }

    if (SOMNUS.overlayCanvas && typeof SOMNUS.overlayCanvas.resize === 'function') {
      SOMNUS.overlayCanvas.resize(pxW, pxH, dpr);
    }

    SOMNUS.emit(SOMNUS.EVENTS.RESIZE, { width: pxW, height: pxH, dpr: dpr });
  }

  function handleVisibilityChange() {
    var hidden = !!(global.document && global.document.hidden);
    SOMNUS.state.paused = hidden;
    SOMNUS.state.paranoia.tabHidden = hidden;
    if (!hidden) {
      lastTs = 0;
      AdaptiveQualityGovernor.resetOnVisibility();
    }
    SOMNUS.emit(SOMNUS.EVENTS.VISIBILITY, { hidden: hidden });
  }

  function handleContextLost(ev) {
    if (ev && typeof ev.preventDefault === 'function') {
      ev.preventDefault();
    }
    contextLost = true;
    fluidProgram = null;
    fogProgram = null;
    worldProgram = null;
    darkroomProgram = null;
    vao = null;
    sceneFBO = null;
    sceneTex = null;
    fluidFBOs[0] = null;
    fluidFBOs[1] = null;
    fluidTexs[0] = null;
    fluidTexs[1] = null;
    fogFBOs[0] = null;
    fogFBOs[1] = null;
    fogTexs[0] = null;
    fogTexs[1] = null;
    activeFluidTex = null;
    activeFogTex = null;
    activeGlyphTex = null;
    dummyGlyphTex = null;
    dummyFluidTex = null;
    dummyFogTex = null;
    if (SOMNUS.glyphSculptor && typeof SOMNUS.glyphSculptor.resetGL === 'function') {
      SOMNUS.glyphSculptor.resetGL();
    }
  }

  function handleContextRestored() {
    contextLost = false;
    if (canvas) {
      var probe = SOMNUS.probeGPU(canvas);
      gl = probe.gl;
      buildPipeline();
      resize();
    }
  }

  function bindGlobalEvents() {
    if (boundEvents) {
      return;
    }
    boundEvents = true;
    if (typeof global.addEventListener === 'function') {
      global.addEventListener('resize', resize, { passive: true });
    }
    if (global.document && typeof global.document.addEventListener === 'function') {
      global.document.addEventListener('visibilitychange', handleVisibilityChange);
    }
    if (canvas && typeof canvas.addEventListener === 'function') {
      canvas.addEventListener('webglcontextlost', handleContextLost, false);
      canvas.addEventListener('webglcontextrestored', handleContextRestored, false);
    }
  }

  function syncRippleUniforms() {
    var ripples = SOMNUS.state.ripples;
    for (var i = 0; i < 12; i++) {
      var r = ripples[i];
      var base = i * 4;
      if (r && r.active) {
        rippleUniformData[base] = r.x;
        rippleUniformData[base + 1] = r.y;
        rippleUniformData[base + 2] = r.radius;
        rippleUniformData[base + 3] = r.strength;
      } else {
        rippleUniformData[base] = 0;
        rippleUniformData[base + 1] = 0;
        rippleUniformData[base + 2] = 0;
        rippleUniformData[base + 3] = 0;
      }
    }
  }

  var UPDATE_MODULE_KEYS = [
    'psycheErosion',
    'interactions',
    'temporalSchism',
    'somaticDrowning',
    'realityBleed',
    'tactileAbyss',
    'diegeticGuidance',
    'glyphSculptor',
    'audioEngine',
    'dreamArchive',
    'metaParanoia',
    'overlayCanvas'
  ];
  var ZERO_SWAY = { x: 0, y: 0, roll: 0 };
  var ZERO_TEAR = { y: 0, stretch: 0, alpha: 0, splash: 0 };

  function update(dt) {
    for (var i = 0; i < UPDATE_MODULE_KEYS.length; i++) {
      var mod = SOMNUS[UPDATE_MODULE_KEYS[i]];
      if (mod && typeof mod.update === 'function') {
        mod.update(dt);
      }
    }
  }

  function render() {
    if (gl && !contextLost && worldProgram && vao) {
      var st = SOMNUS.state;
      var hasSceneFBO = !!(sceneFBO && sceneTex && darkroomProgram);
      var hasFluidPingPong = !!(fluidProgram && fluidFBOs[0] && fluidFBOs[1] && fluidTexs[0] && fluidTexs[1]);
      var sceneIsHDR = (sceneFboFormatLabel === 'RGBA16F' || sceneFboFormatLabel === 'RGBA32F') ? 1.0 : 0.0;

      if (SOMNUS.glyphSculptor && typeof SOMNUS.glyphSculptor.syncTexture === 'function') {
        activeGlyphTex = SOMNUS.glyphSculptor.syncTexture(gl) || activeGlyphTex;
      }

      if (!hasPrevPointer) {
        prevPointerX = st.pointer.x;
        prevPointerY = st.pointer.y;
        hasPrevPointer = true;
      }

      syncRippleUniforms();
      gl.bindVertexArray(vao);

      var glyphTexToBind = activeGlyphTex || dummyGlyphTex;
      var glyphW = (SOMNUS.glyphSculptor && SOMNUS.glyphSculptor.FIELD_WIDTH) || 320;
      var glyphH = (SOMNUS.glyphSculptor && SOMNUS.glyphSculptor.FIELD_HEIGHT) || 200;

      var snap = st.pastSnapshot;
      var dop = st.doppelganger;
      var schism = st.schismIntensity || 0;
      var seamX = typeof st.seamX === 'number' ? st.seamX : 0.5;
      var dualGlyphMix = st.glyph.dualMix || 0;
      var timePast = (snap && snap.ready) ? snap.time : st.time;
      var breathPast = (snap && snap.ready) ? snap.breathValue : st.breathValue;
      var eyelidPast = (snap && snap.ready) ? snap.eyelidOpen : st.eyelidOpen;
      var heartbeatPast = (snap && snap.ready) ? snap.heartbeatPulse : st.heartbeatPulse;
      var heartbeatGlowPast = (snap && snap.ready) ? snap.heartbeatGlow : st.heartbeatGlow;
      var cursorPastX = (snap && snap.ready) ? snap.cursorX : st.pointer.x;
      var cursorPastY = (snap && snap.ready) ? snap.cursorY : st.pointer.y;
      var gazePastX = (snap && snap.ready) ? snap.gazeX : st.gaze.x;
      var gazePastY = (snap && snap.ready) ? snap.gazeY : st.gaze.y;
      var camRollPast = (snap && snap.ready) ? snap.cameraRoll : st.cameraRoll;
      var camYawPast = (snap && snap.ready && typeof snap.cameraYaw === 'number') ? snap.cameraYaw : (st.cameraYaw || 0);
      var camPitchPast = (snap && snap.ready && typeof snap.cameraPitch === 'number') ? snap.cameraPitch : (st.cameraPitch || 0);
      var dollyPast = (snap && snap.ready) ? snap.dollyZoom : st.dollyZoom;
      var dopX = dop ? dop.x : 0.72;
      var dopY = dop ? dop.y : 0.5;
      var dopPrevX = dop ? dop.prevX : dopX;
      var dopPrevY = dop ? dop.prevY : dopY;
      var dopVx = dop ? dop.vx : 0;
      var dopVy = dop ? dop.vy : 0;
      var dopFluid = dop ? (dop.fluidInject || 0) : 0;
      var touchBurst = dop ? (dop.touchBurst || 0) : 0;
      var touchCharge = dop ? (dop.touchCharge || 0) : 0;
      var touchY = dop ? (dop.touchY !== undefined ? dop.touchY : 0.5) : 0.5;

      // Pass 0: Real GPU Ping-Pong Curl-Noise Fluid Advection & Retinal Burn-In
      if (hasFluidPingPong) {
        var writeIdx = 1 - fluidReadIdx;
        gl.bindFramebuffer(gl.FRAMEBUFFER, fluidFBOs[writeIdx]);
        gl.viewport(0, 0, fluidWidth, fluidHeight);
        gl.useProgram(fluidProgram);

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, glyphTexToBind);
        if (fluidUniforms.glyphField !== null) {
          gl.uniform1i(fluidUniforms.glyphField, 0);
        }

        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, fluidTexs[fluidReadIdx]);
        if (fluidUniforms.prevFluid !== null) {
          gl.uniform1i(fluidUniforms.prevFluid, 1);
        }

        gl.uniform2f(fluidUniforms.texelSize, 1.0 / fluidWidth, 1.0 / fluidHeight);
        gl.uniform2f(fluidUniforms.resolution, fluidWidth, fluidHeight);
        gl.uniform1f(fluidUniforms.time, st.time);
        gl.uniform1f(fluidUniforms.dt, st.dt > 0 ? st.dt : (1 / 60));
        gl.uniform1f(fluidUniforms.breath, st.breathValue);
        gl.uniform1f(fluidUniforms.heartbeat, st.heartbeatPulse);
        gl.uniform1f(fluidUniforms.heartbeatGlow, st.heartbeatGlow);
        gl.uniform1f(fluidUniforms.madness, st.madness);
        gl.uniform1f(fluidUniforms.eyelidOpen, st.eyelidOpen);
        if (fluidUniforms.eyelidPast !== null) {
          gl.uniform1f(fluidUniforms.eyelidPast, eyelidPast);
        }
        gl.uniform1f(fluidUniforms.glyphReveal, st.glyph.reveal);
        gl.uniform1f(fluidUniforms.mirrorReveal, st.glyph.mirrorReveal || 0);
        gl.uniform1f(fluidUniforms.warningBlend, st.glyph.warningBlend || 0);
        if (fluidUniforms.dualGlyphMix !== null) {
          gl.uniform1f(fluidUniforms.dualGlyphMix, dualGlyphMix);
        }
        if (fluidUniforms.glyphPoetics !== null) {
          gl.uniform4f(
            fluidUniforms.glyphPoetics,
            st.glyph.erosionProgress || 0,
            st.glyph.poeticEyeLinger || 0,
            st.glyph.palimpsestAlpha || 0,
            st.glyph.coupletReplyMix || 0
          );
        }
        if (fluidUniforms.schism !== null) {
          gl.uniform1f(fluidUniforms.schism, schism);
        }
        if (fluidUniforms.seamX !== null) {
          gl.uniform1f(fluidUniforms.seamX, seamX);
        }
        if (fluidUniforms.touchBurst !== null) {
          gl.uniform1f(fluidUniforms.touchBurst, touchBurst);
        }
        if (fluidUniforms.touchY !== null) {
          gl.uniform1f(fluidUniforms.touchY, touchY);
        }
        gl.uniform2f(fluidUniforms.pointer, st.pointer.x, st.pointer.y);
        gl.uniform2f(fluidUniforms.prevPointer, prevPointerX, prevPointerY);
        gl.uniform2f(fluidUniforms.pointerVel, st.pointer.vx, st.pointer.vy);
        gl.uniform1f(fluidUniforms.pointerSpeed, st.pointer.speed);
        gl.uniform1f(fluidUniforms.pointerDown, st.pointer.down ? 1.0 : 0.0);
        if (fluidUniforms.doppelgangerPos !== null) {
          gl.uniform2f(fluidUniforms.doppelgangerPos, dopX, dopY);
        }
        if (fluidUniforms.prevDoppelgangerPos !== null) {
          gl.uniform2f(fluidUniforms.prevDoppelgangerPos, dopPrevX, dopPrevY);
        }
        if (fluidUniforms.doppelgangerVel !== null) {
          gl.uniform2f(fluidUniforms.doppelgangerVel, dopVx, dopVy);
        }
        if (fluidUniforms.doppelgangerFluid !== null) {
          gl.uniform1f(fluidUniforms.doppelgangerFluid, dopFluid);
        }
        gl.uniform2f(fluidUniforms.gaze, st.gaze.x, st.gaze.y);
        gl.uniform2f(fluidUniforms.vortexPos, st.vortex.centerX, st.vortex.centerY);
        gl.uniform1f(fluidUniforms.vortexStrength, st.vortex.strength);
        gl.uniform1f(fluidUniforms.vortexDir, st.vortex.direction || 1.0);
        if (fluidUniforms.burnBoost !== null) {
          gl.uniform1f(fluidUniforms.burnBoost, st.eyelidSlamBurn || 0);
        }
        if (fluidUniforms.openingBurn !== null) {
          gl.uniform1f(fluidUniforms.openingBurn, (st.opening && st.opening.retinalBurn) || 0);
        }
        if (fluidUniforms.faLight !== null) {
          gl.uniform1f(fluidUniforms.faLight, st.falseAwakening.lightFlash || 0);
        }
        if (fluidUniforms.faTextBurn !== null) {
          gl.uniform1f(fluidUniforms.faTextBurn, st.falseAwakening.textBurn || 0);
        }
        if (fluidUniforms.aphasiaPos !== null) {
          gl.uniform2f(fluidUniforms.aphasiaPos, st.pointer.x, st.pointer.y);
        }
        if (fluidUniforms.aphasiaBurst !== null) {
          gl.uniform1f(fluidUniforms.aphasiaBurst, st.glyph.aphasiaEnergy || 0);
        }
        var tac = st.tactile;
        if (fluidUniforms.relicPos !== null) {
          gl.uniform2f(fluidUniforms.relicPos, tac ? (tac.relicPullX || 0.5) : 0.5, tac ? (tac.relicPullY || 0.5) : 0.5);
        }
        if (fluidUniforms.relicVel !== null) {
          gl.uniform2f(fluidUniforms.relicVel, tac ? (tac.relicPullVx || 0) : 0, tac ? (tac.relicPullVy || 0) : 0);
        }
        if (fluidUniforms.relicPull !== null) {
          gl.uniform1f(fluidUniforms.relicPull, tac ? (tac.relicFluidInject || 0) : 0);
        }
        if (fluidUniforms.quietFloor !== null) {
          gl.uniform1f(fluidUniforms.quietFloor, st.quietFloorProgress || 0);
        }
        if (fluidUniforms.moonTear !== null) {
          var mtFluid = st.moonTear || ZERO_TEAR;
          gl.uniform4f(fluidUniforms.moonTear, mtFluid.y || 0, mtFluid.stretch || 0, mtFluid.alpha || 0, mtFluid.splash || 0);
        }
        if (fluidUniforms.ripples !== null) {
          gl.uniform4fv(fluidUniforms.ripples, rippleUniformData);
        }

        gl.drawArrays(gl.TRIANGLES, 0, 3);

        fluidReadIdx = writeIdx;
        activeFluidTex = fluidTexs[fluidReadIdx];
      }

      var fluidTexToBind = activeFluidTex || dummyFluidTex;

      // Pass 0.5: Half-Res GPU Ping-Pong Cold-Glass Condensation & Gravity Droplets
      var hasFogPingPong = !!(fogProgram && fogFBOs[0] && fogFBOs[1] && fogTexs[0] && fogTexs[1]);
      if (hasFogPingPong) {
        var fogWriteIdx = 1 - fogReadIdx;
        gl.bindFramebuffer(gl.FRAMEBUFFER, fogFBOs[fogWriteIdx]);
        gl.viewport(0, 0, fogWidth, fogHeight);
        gl.useProgram(fogProgram);

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, fogTexs[fogReadIdx]);
        if (fogUniforms.prevFog !== null) {
          gl.uniform1i(fogUniforms.prevFog, 0);
        }
        if (fogUniforms.texelSize !== null) {
          gl.uniform2f(fogUniforms.texelSize, 1.0 / fogWidth, 1.0 / fogHeight);
        }
        if (fogUniforms.resolution !== null) {
          gl.uniform2f(fogUniforms.resolution, fogWidth, fogHeight);
        }
        if (fogUniforms.time !== null) {
          gl.uniform1f(fogUniforms.time, st.time);
        }
        if (fogUniforms.dt !== null) {
          gl.uniform1f(fogUniforms.dt, st.dt);
        }
        if (fogUniforms.breathPhase !== null) {
          gl.uniform1f(fogUniforms.breathPhase, st.breathPhase || 0);
        }
        if (fogUniforms.breathVelocity !== null) {
          gl.uniform1f(fogUniforms.breathVelocity, st.breathVelocity || 0);
        }
        if (fogUniforms.madness !== null) {
          gl.uniform1f(fogUniforms.madness, st.madness || 0);
        }
        if (fogUniforms.submersion !== null) {
          gl.uniform1f(fogUniforms.submersion, st.submersionLevel || 0);
        }
        if (fogUniforms.tankTilt !== null) {
          gl.uniform1f(fogUniforms.tankTilt, st.tankTilt || 0);
        }
        if (fogUniforms.surfaceDropletSurge !== null) {
          gl.uniform1f(fogUniforms.surfaceDropletSurge, st.surfaceDropletSurge || 0);
        }
        if (fogUniforms.maxFog !== null) {
          var vwFogCap = (st.visualWeights && typeof st.visualWeights.fogCap === 'number')
            ? st.visualWeights.fogCap
            : ((st.pacing && typeof st.pacing.maxFog === 'number') ? st.pacing.maxFog : 0.64);
          gl.uniform1f(fogUniforms.maxFog, vwFogCap);
        }
        if (fogUniforms.openingFogWave !== null) {
          gl.uniform1f(fogUniforms.openingFogWave, (st.opening && st.opening.active) ? (st.opening.fogWave || 0) : 0);
        }
        if (fogUniforms.pointer !== null) {
          gl.uniform2f(fogUniforms.pointer, st.pointer.x, st.pointer.y);
        }
        if (fogUniforms.prevPointer !== null) {
          gl.uniform2f(fogUniforms.prevPointer, prevPointerX, prevPointerY);
        }
        if (fogUniforms.pointerSpeed !== null) {
          gl.uniform1f(fogUniforms.pointerSpeed, st.pointer.speed || 0);
        }
        if (fogUniforms.pointerDown !== null) {
          gl.uniform1f(fogUniforms.pointerDown, st.pointer.down ? 1.0 : 0.0);
        }
        if (fogUniforms.pointerActive !== null) {
          gl.uniform1f(fogUniforms.pointerActive, st.pointer.active ? 1.0 : 0.0);
        }
        var psyFog = st.psyche || EMPTY_OBJ;
        if (fogUniforms.palmThermal !== null) {
          gl.uniform4f(
            fogUniforms.palmThermal,
            typeof psyFog.palmWarmthX === 'number' ? psyFog.palmWarmthX : st.pointer.x,
            typeof psyFog.palmWarmthY === 'number' ? psyFog.palmWarmthY : st.pointer.y,
            st.palmWarmthIntensity || 0,
            psyFog.palmFrostIntensity || 0
          );
        }
        if (fogUniforms.lanternHeat !== null) {
          var tacFog = st.tactile || EMPTY_OBJ;
          gl.uniform3f(
            fogUniforms.lanternHeat,
            typeof tacFog.lanternHeatX === 'number' ? tacFog.lanternHeatX : 0.5,
            typeof tacFog.lanternHeatY === 'number' ? tacFog.lanternHeatY : 0.5,
            tacFog.lanternHeatStrength || 0
          );
        }

        gl.drawArrays(gl.TRIANGLES, 0, 3);

        fogReadIdx = fogWriteIdx;
        activeFogTex = fogTexs[fogReadIdx];
      }

      var fogTexToBind = activeFogTex || dummyFogTex;

      // Pass 1: 3D Non-Euclidean Sanctuary, Blind Eclipse, Black Sea Caustics & Madness Echo
      var pass1W = hasSceneFBO ? fboWidth : st.width;
      var pass1H = hasSceneFBO ? fboHeight : st.height;
      gl.bindFramebuffer(gl.FRAMEBUFFER, hasSceneFBO ? sceneFBO : null);
      gl.viewport(0, 0, pass1W, pass1H);
      gl.useProgram(worldProgram);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, glyphTexToBind);
      if (worldUniforms.glyphField !== null) {
        gl.uniform1i(worldUniforms.glyphField, 0);
      }

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, fluidTexToBind);
      if (worldUniforms.fluidFBO !== null) {
        gl.uniform1i(worldUniforms.fluidFBO, 1);
      }

      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, fogTexToBind);
      if (worldUniforms.fogFBO !== null) {
        gl.uniform1i(worldUniforms.fogFBO, 2);
      }
      if (worldUniforms.submersion !== null) {
        gl.uniform1f(worldUniforms.submersion, st.submersionLevel || 0);
      }
      if (worldUniforms.sceneIsHDR !== null) {
        gl.uniform1f(worldUniforms.sceneIsHDR, sceneIsHDR);
      }

      gl.uniform1f(worldUniforms.time, st.time);
      gl.uniform2f(worldUniforms.resolution, pass1W, pass1H);
      gl.uniform1f(worldUniforms.breath, st.breathValue);
      gl.uniform1f(worldUniforms.heartbeat, st.heartbeatPulse);
      gl.uniform1f(worldUniforms.heartbeatGlow, st.heartbeatGlow);
      gl.uniform1f(worldUniforms.madness, st.madness);
      gl.uniform1f(worldUniforms.dreamDepth, st.dreamDepth);
      if (worldUniforms.dreamLayer !== null) {
        gl.uniform1f(worldUniforms.dreamLayer, st.dreamLayer || 1);
      }
      gl.uniform2f(worldUniforms.pointer, st.pointer.x, st.pointer.y);
      gl.uniform2f(worldUniforms.gaze, st.gaze.x, st.gaze.y);
      gl.uniform1f(worldUniforms.dollyZoom, st.dollyZoom);
      gl.uniform1f(worldUniforms.cameraRoll, st.cameraRoll);
      if (worldUniforms.cameraYaw !== null) {
        gl.uniform1f(worldUniforms.cameraYaw, st.cameraYaw || 0);
      }
      if (worldUniforms.cameraPitch !== null) {
        gl.uniform1f(worldUniforms.cameraPitch, st.cameraPitch || 0);
      }
      if (worldUniforms.bodySway !== null) {
        var sway = st.bodySway || ZERO_SWAY;
        gl.uniform3f(worldUniforms.bodySway, sway.x || 0, sway.y || 0, sway.roll || 0);
      }
      if (worldUniforms.moonTear !== null) {
        var mt = st.moonTear || ZERO_TEAR;
        gl.uniform4f(worldUniforms.moonTear, mt.y || 0, mt.stretch || 0, mt.alpha || 0, mt.splash || 0);
      }
      if (worldUniforms.causticSharp !== null) {
        gl.uniform1f(worldUniforms.causticSharp, st.causticSharpness || 0);
      }
      if (worldUniforms.vortexPos !== null) {
        gl.uniform2f(worldUniforms.vortexPos, st.vortex.centerX, st.vortex.centerY);
      }
      if (worldUniforms.vortexStrength !== null) {
        gl.uniform1f(worldUniforms.vortexStrength, st.vortex.strength || 0);
      }
      if (worldUniforms.vortexDir !== null) {
        gl.uniform1f(worldUniforms.vortexDir, st.vortex.direction || 1);
      }
      if (worldUniforms.faLight !== null) {
        gl.uniform1f(worldUniforms.faLight, st.falseAwakening.lightFlash || 0);
      }
      if (worldUniforms.faTextBurn !== null) {
        gl.uniform1f(worldUniforms.faTextBurn, st.falseAwakening.textBurn || 0);
      }
      if (worldUniforms.ripples !== null) {
        gl.uniform4fv(worldUniforms.ripples, rippleUniformData);
      }
      if (worldUniforms.glyphTexel !== null) {
        gl.uniform2f(worldUniforms.glyphTexel, 1.0 / glyphW, 1.0 / glyphH);
      }
      gl.uniform1f(worldUniforms.glyphReveal, st.glyph.reveal);
      if (worldUniforms.mirrorReveal !== null) {
        gl.uniform1f(worldUniforms.mirrorReveal, st.glyph.mirrorReveal || 0);
      }
      if (worldUniforms.warningBlend !== null) {
        gl.uniform1f(worldUniforms.warningBlend, st.glyph.warningBlend || 0);
      }
      if (worldUniforms.dualGlyphMix !== null) {
        gl.uniform1f(worldUniforms.dualGlyphMix, dualGlyphMix);
      }
      if (worldUniforms.glyphPoetics !== null) {
        gl.uniform4f(
          worldUniforms.glyphPoetics,
          st.glyph.erosionProgress || 0,
          st.glyph.poeticEyeLinger || 0,
          st.glyph.palimpsestAlpha || 0,
          st.glyph.coupletReplyMix || 0
        );
      }
      gl.uniform1f(worldUniforms.fluidMix, activeFluidTex ? 1.0 : 0.0);
      if (worldUniforms.tabReturnShock !== null) {
        gl.uniform1f(worldUniforms.tabReturnShock, st.tabReturnShock || 0);
      }
      if (worldUniforms.quietFloor !== null) {
        gl.uniform1f(worldUniforms.quietFloor, st.quietFloorProgress || 0);
      }
      if (worldUniforms.quietShatter !== null) {
        gl.uniform1f(worldUniforms.quietShatter, (st.quietFloor && st.quietFloor.shatterFlash) || 0);
      }
      if (worldUniforms.tankTilt !== null) {
        gl.uniform1f(worldUniforms.tankTilt, st.tankTilt || 0);
      }
      if (worldUniforms.realMoonPhase !== null) {
        gl.uniform1f(worldUniforms.realMoonPhase, typeof st.realMoonPhase === 'number' ? st.realMoonPhase : 0.5);
      }
      if (worldUniforms.circadianNight !== null) {
        gl.uniform1f(worldUniforms.circadianNight, typeof st.circadianNight === 'number' ? st.circadianNight : 0.5);
      }
      if (worldUniforms.volumetricSteps !== null) {
        gl.uniform1f(worldUniforms.volumetricSteps, AdaptiveQualityGovernor.volumetricStepsSmooth);
      }
      var vw = st.visualWeights || EMPTY_OBJ;
      if (worldUniforms.visualWeights !== null) {
        gl.uniform4f(
          worldUniforms.visualWeights,
          typeof vw.tier1Climax === 'number' ? vw.tier1Climax : 0.0,
          typeof vw.tier2Optical === 'number' ? vw.tier2Optical : 1.0,
          typeof vw.tier3Somatic === 'number' ? vw.tier3Somatic : 1.0,
          typeof vw.tier4Detail === 'number' ? vw.tier4Detail : 1.0
        );
      }
      if (worldUniforms.schism !== null) {
        gl.uniform1f(worldUniforms.schism, schism);
      }
      if (worldUniforms.seamX !== null) {
        gl.uniform1f(worldUniforms.seamX, seamX);
      }
      if (worldUniforms.touchBurst !== null) {
        gl.uniform1f(worldUniforms.touchBurst, touchBurst);
      }
      if (worldUniforms.touchCharge !== null) {
        gl.uniform1f(worldUniforms.touchCharge, touchCharge);
      }
      if (worldUniforms.timePast !== null) {
        gl.uniform1f(worldUniforms.timePast, timePast);
      }
      if (worldUniforms.breathPast !== null) {
        gl.uniform1f(worldUniforms.breathPast, breathPast);
      }
      if (worldUniforms.eyelidPast !== null) {
        gl.uniform1f(worldUniforms.eyelidPast, eyelidPast);
      }
      if (worldUniforms.heartbeatPast !== null) {
        gl.uniform1f(worldUniforms.heartbeatPast, heartbeatPast);
      }
      if (worldUniforms.heartbeatGlowPast !== null) {
        gl.uniform1f(worldUniforms.heartbeatGlowPast, heartbeatGlowPast);
      }
      if (worldUniforms.cursorPast !== null) {
        gl.uniform2f(worldUniforms.cursorPast, cursorPastX, cursorPastY);
      }
      if (worldUniforms.gazePast !== null) {
        gl.uniform2f(worldUniforms.gazePast, gazePastX, gazePastY);
      }
      if (worldUniforms.camRollPast !== null) {
        gl.uniform1f(worldUniforms.camRollPast, camRollPast);
      }
      if (worldUniforms.camYawPast !== null) {
        gl.uniform1f(worldUniforms.camYawPast, camYawPast);
      }
      if (worldUniforms.camPitchPast !== null) {
        gl.uniform1f(worldUniforms.camPitchPast, camPitchPast);
      }
      if (worldUniforms.dollyPast !== null) {
        gl.uniform1f(worldUniforms.dollyPast, dollyPast);
      }
      if (worldUniforms.doppelgangerPos !== null) {
        gl.uniform2f(worldUniforms.doppelgangerPos, dopX, dopY);
      }

      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // Pass 2: Large-Format Darkroom Optical Engine (Poisson Bokeh, Cat's-Eye, Iris Adaptation, Purkinje, Double-X)
      if (hasSceneFBO) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, st.width, st.height);
        gl.useProgram(darkroomProgram);

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, glyphTexToBind);
        if (darkroomUniforms.glyphField !== null) {
          gl.uniform1i(darkroomUniforms.glyphField, 0);
        }

        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, fluidTexToBind);
        if (darkroomUniforms.fluidFBO !== null) {
          gl.uniform1i(darkroomUniforms.fluidFBO, 1);
        }

        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, sceneTex);
        if (darkroomUniforms.sceneTex !== null) {
          gl.uniform1i(darkroomUniforms.sceneTex, 2);
        }

        gl.activeTexture(gl.TEXTURE3);
        gl.bindTexture(gl.TEXTURE_2D, fogTexToBind);
        if (darkroomUniforms.fogFBO !== null) {
          gl.uniform1i(darkroomUniforms.fogFBO, 3);
        }
        if (darkroomUniforms.fogTexelSize !== null) {
          gl.uniform2f(darkroomUniforms.fogTexelSize, fogWidth > 0 ? (1.0 / fogWidth) : 0.002, fogHeight > 0 ? (1.0 / fogHeight) : 0.002);
        }
        if (darkroomUniforms.submersion !== null) {
          gl.uniform1f(darkroomUniforms.submersion, st.submersionLevel || 0);
        }
        if (darkroomUniforms.oxygen !== null) {
          gl.uniform1f(darkroomUniforms.oxygen, st.oxygenLevel !== undefined ? st.oxygenLevel : 1.0);
        }
        if (darkroomUniforms.holdingBreath !== null) {
          gl.uniform1f(darkroomUniforms.holdingBreath, st.holdingBreath ? 1.0 : 0.0);
        }
        if (darkroomUniforms.quietFloor !== null) {
          gl.uniform1f(darkroomUniforms.quietFloor, st.quietFloorProgress || 0);
        }
        if (darkroomUniforms.quietShatter !== null) {
          gl.uniform1f(darkroomUniforms.quietShatter, (st.quietFloor && st.quietFloor.shatterFlash) || 0);
        }
        if (darkroomUniforms.tankTilt !== null) {
          gl.uniform1f(darkroomUniforms.tankTilt, st.tankTilt || 0);
        }
        if (darkroomUniforms.realMoonPhase !== null) {
          gl.uniform1f(darkroomUniforms.realMoonPhase, typeof st.realMoonPhase === 'number' ? st.realMoonPhase : 0.5);
        }
        if (darkroomUniforms.circadianNight !== null) {
          gl.uniform1f(darkroomUniforms.circadianNight, typeof st.circadianNight === 'number' ? st.circadianNight : 0.5);
        }
        if (darkroomUniforms.tankSqueeze !== null) {
          gl.uniform1f(darkroomUniforms.tankSqueeze, st.tankSqueezePulse || 0);
        }
        if (darkroomUniforms.shutterFlash !== null) {
          // Ensure pristine un-darkened capture on the exact frame captureRequested fires
          gl.uniform1f(darkroomUniforms.shutterFlash, st.captureRequested ? 0.0 : (st.shutterFlash || 0));
        }
        if (darkroomUniforms.focusDepth !== null) {
          gl.uniform1f(darkroomUniforms.focusDepth, typeof st.focusDepth === 'number' ? st.focusDepth : 0.42);
        }
        if (darkroomUniforms.irisExposure !== null) {
          gl.uniform1f(darkroomUniforms.irisExposure, typeof st.irisExposure === 'number' ? st.irisExposure : 1.0);
        }
        if (darkroomUniforms.purkinjeFactor !== null) {
          gl.uniform1f(darkroomUniforms.purkinjeFactor, typeof st.purkinjeFactor === 'number' ? st.purkinjeFactor : 0.24);
        }
        if (darkroomUniforms.sceneIsHDR !== null) {
          gl.uniform1f(darkroomUniforms.sceneIsHDR, sceneIsHDR);
        }
        if (darkroomUniforms.palmThermal !== null) {
          var psyDr = st.psyche || EMPTY_OBJ;
          gl.uniform4f(
            darkroomUniforms.palmThermal,
            typeof psyDr.palmWarmthX === 'number' ? psyDr.palmWarmthX : st.pointer.x,
            typeof psyDr.palmWarmthY === 'number' ? psyDr.palmWarmthY : st.pointer.y,
            st.palmWarmthIntensity || 0,
            psyDr.palmFrostIntensity || 0
          );
        }
        if (darkroomUniforms.bodyWarmth !== null) {
          gl.uniform1f(darkroomUniforms.bodyWarmth, typeof st.bodyWarmth === 'number' ? st.bodyWarmth : 1.0);
        }
        if (darkroomUniforms.visualWeights !== null) {
          gl.uniform4f(
            darkroomUniforms.visualWeights,
            typeof vw.tier1Climax === 'number' ? vw.tier1Climax : 0.0,
            typeof vw.tier2Optical === 'number' ? vw.tier2Optical : 1.0,
            typeof vw.tier3Somatic === 'number' ? vw.tier3Somatic : 1.0,
            typeof vw.tier4Detail === 'number' ? vw.tier4Detail : 1.0
          );
        }

        gl.uniform2f(darkroomUniforms.resolution, st.width, st.height);
        gl.uniform1f(darkroomUniforms.time, st.time);
        if (darkroomUniforms.timePast !== null) {
          gl.uniform1f(darkroomUniforms.timePast, timePast);
        }
        gl.uniform1f(darkroomUniforms.eyelidOpen, st.eyelidOpen);
        if (darkroomUniforms.eyelidPast !== null) {
          gl.uniform1f(darkroomUniforms.eyelidPast, eyelidPast);
        }
        gl.uniform1f(darkroomUniforms.eyelidBloodshot, st.eyelidBloodshot);
        if (darkroomUniforms.eyelidTearTension !== null) {
          gl.uniform1f(darkroomUniforms.eyelidTearTension, st.eyelidTearTension);
        }
        gl.uniform1f(darkroomUniforms.heartbeat, st.heartbeatPulse);
        if (darkroomUniforms.heartbeatPast !== null) {
          gl.uniform1f(darkroomUniforms.heartbeatPast, heartbeatPast);
        }
        gl.uniform1f(darkroomUniforms.heartbeatGlow, st.heartbeatGlow);
        if (darkroomUniforms.heartbeatGlowPast !== null) {
          gl.uniform1f(darkroomUniforms.heartbeatGlowPast, heartbeatGlowPast);
        }
        gl.uniform1f(darkroomUniforms.madness, st.madness);
        if (darkroomUniforms.glyphReveal !== null) {
          gl.uniform1f(darkroomUniforms.glyphReveal, st.glyph.reveal);
        }
        if (darkroomUniforms.mirrorReveal !== null) {
          gl.uniform1f(darkroomUniforms.mirrorReveal, st.glyph.mirrorReveal || 0);
        }
        if (darkroomUniforms.dualGlyphMix !== null) {
          gl.uniform1f(darkroomUniforms.dualGlyphMix, dualGlyphMix);
        }
        if (darkroomUniforms.warningBlend !== null) {
          gl.uniform1f(darkroomUniforms.warningBlend, st.glyph.warningBlend || 0);
        }
        if (darkroomUniforms.faLight !== null) {
          gl.uniform1f(darkroomUniforms.faLight, st.falseAwakening.lightFlash || 0);
        }
        if (darkroomUniforms.faCrack !== null) {
          gl.uniform1f(darkroomUniforms.faCrack, st.falseAwakening.crackProgress || 0);
        }
        if (darkroomUniforms.faTextBurn !== null) {
          gl.uniform1f(darkroomUniforms.faTextBurn, st.falseAwakening.textBurn || 0);
        }
        if (darkroomUniforms.flashback !== null) {
          gl.uniform1f(darkroomUniforms.flashback, st.flashback.intensity || 0);
        }
        if (darkroomUniforms.flashbackPupil !== null) {
          gl.uniform1f(darkroomUniforms.flashbackPupil, st.flashback.pupilFlash || 0);
        }
        if (darkroomUniforms.flashbackSeed !== null) {
          gl.uniform1f(darkroomUniforms.flashbackSeed, st.flashback.seed || 0);
        }
        if (darkroomUniforms.phosphene !== null) {
          gl.uniform1f(darkroomUniforms.phosphene, st.inversion.phosphene || 0);
        }
        if (darkroomUniforms.eyelidTremor !== null) {
          gl.uniform1f(darkroomUniforms.eyelidTremor, st.eyelidTremor || 0);
        }
        if (darkroomUniforms.resetSwallow !== null) {
          gl.uniform1f(darkroomUniforms.resetSwallow, st.resetRing.swallowFlash || 0);
        }
        if (darkroomUniforms.tabReturnShock !== null) {
          gl.uniform1f(darkroomUniforms.tabReturnShock, st.tabReturnShock || 0);
        }
        if (darkroomUniforms.schism !== null) {
          gl.uniform1f(darkroomUniforms.schism, schism);
        }
        if (darkroomUniforms.seamX !== null) {
          gl.uniform1f(darkroomUniforms.seamX, seamX);
        }
        if (darkroomUniforms.touchBurst !== null) {
          gl.uniform1f(darkroomUniforms.touchBurst, touchBurst);
        }
        if (darkroomUniforms.touchCharge !== null) {
          gl.uniform1f(darkroomUniforms.touchCharge, touchCharge);
        }
        if (darkroomUniforms.touchY !== null) {
          gl.uniform1f(darkroomUniforms.touchY, touchY);
        }

        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }

      gl.bindVertexArray(null);
      prevPointerX = st.pointer.x;
      prevPointerY = st.pointer.y;
    }

    if (SOMNUS.overlayCanvas && typeof SOMNUS.overlayCanvas.render === 'function') {
      SOMNUS.overlayCanvas.render();
    }

    // Stage 12/16: Zero-black-screen synchronous WebGL end-of-frame capture hook (preserveDrawingBuffer stays false)
    if (SOMNUS.state.captureRequested) {
      SOMNUS.state.captureRequested = false;
      if (SOMNUS.dreamArchive && typeof SOMNUS.dreamArchive.executeSyncCapture === 'function') {
        var ovCanvas = overlayCanvasEl || (global.document ? global.document.getElementById('overlay-canvas') : null);
        SOMNUS.dreamArchive.executeSyncCapture(canvas, ovCanvas);
      }
    }
  }

  function warmOpeningFluid() {
    if (!gl || contextLost || !fluidProgram || !vao || !fluidFBOs[0] || !fluidFBOs[1]) {
      return;
    }
    var st = SOMNUS.state;
    if (SOMNUS.glyphSculptor && typeof SOMNUS.glyphSculptor.syncTexture === 'function') {
      activeGlyphTex = SOMNUS.glyphSculptor.syncTexture(gl) || activeGlyphTex;
    }
    var glyphTexToBind = activeGlyphTex || dummyGlyphTex;
    if (!glyphTexToBind) {
      return;
    }
    gl.bindVertexArray(vao);
    for (var step = 0; step < 12; step++) {
      var writeIdx = 1 - fluidReadIdx;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fluidFBOs[writeIdx]);
      gl.viewport(0, 0, fluidWidth, fluidHeight);
      gl.useProgram(fluidProgram);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, glyphTexToBind);
      if (fluidUniforms.glyphField !== null) {
        gl.uniform1i(fluidUniforms.glyphField, 0);
      }
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, fluidTexs[fluidReadIdx]);
      if (fluidUniforms.prevFluid !== null) {
        gl.uniform1i(fluidUniforms.prevFluid, 1);
      }
      gl.uniform2f(fluidUniforms.texelSize, 1.0 / fluidWidth, 1.0 / fluidHeight);
      gl.uniform2f(fluidUniforms.resolution, fluidWidth, fluidHeight);
      gl.uniform1f(fluidUniforms.time, step * (1 / 60));
      gl.uniform1f(fluidUniforms.dt, 0.032);
      gl.uniform1f(fluidUniforms.breath, st.breathValue);
      gl.uniform1f(fluidUniforms.heartbeat, st.heartbeatPulse);
      gl.uniform1f(fluidUniforms.heartbeatGlow, st.heartbeatGlow);
      gl.uniform1f(fluidUniforms.madness, st.madness);
      gl.uniform1f(fluidUniforms.eyelidOpen, 0.0);
      if (fluidUniforms.eyelidPast !== null) {
        gl.uniform1f(fluidUniforms.eyelidPast, 0.0);
      }
      gl.uniform1f(fluidUniforms.glyphReveal, st.glyph.reveal);
      gl.uniform1f(fluidUniforms.mirrorReveal, 0.0);
      gl.uniform1f(fluidUniforms.warningBlend, 0.0);
      if (fluidUniforms.dualGlyphMix !== null) {
        gl.uniform1f(fluidUniforms.dualGlyphMix, 0.0);
      }
      if (fluidUniforms.glyphPoetics !== null) {
        gl.uniform4f(fluidUniforms.glyphPoetics, 0.0, 0.0, 0.0, 0.0);
      }
      if (fluidUniforms.schism !== null) {
        gl.uniform1f(fluidUniforms.schism, 0.0);
      }
      if (fluidUniforms.seamX !== null) {
        gl.uniform1f(fluidUniforms.seamX, 0.5);
      }
      if (fluidUniforms.touchBurst !== null) {
        gl.uniform1f(fluidUniforms.touchBurst, 0.0);
      }
      if (fluidUniforms.touchY !== null) {
        gl.uniform1f(fluidUniforms.touchY, 0.5);
      }
      gl.uniform2f(fluidUniforms.pointer, 0.5, 0.5);
      gl.uniform2f(fluidUniforms.prevPointer, 0.5, 0.5);
      gl.uniform2f(fluidUniforms.pointerVel, 0.0, 0.0);
      gl.uniform1f(fluidUniforms.pointerSpeed, 0.0);
      gl.uniform1f(fluidUniforms.pointerDown, 0.0);
      if (fluidUniforms.doppelgangerPos !== null) {
        gl.uniform2f(fluidUniforms.doppelgangerPos, 0.72, 0.5);
      }
      if (fluidUniforms.prevDoppelgangerPos !== null) {
        gl.uniform2f(fluidUniforms.prevDoppelgangerPos, 0.72, 0.5);
      }
      if (fluidUniforms.doppelgangerVel !== null) {
        gl.uniform2f(fluidUniforms.doppelgangerVel, 0.0, 0.0);
      }
      if (fluidUniforms.doppelgangerFluid !== null) {
        gl.uniform1f(fluidUniforms.doppelgangerFluid, 0.0);
      }
      gl.uniform2f(fluidUniforms.gaze, 0.5, 0.5);
      gl.uniform2f(fluidUniforms.vortexPos, 0.5, 0.5);
      gl.uniform1f(fluidUniforms.vortexStrength, 0.0);
      gl.uniform1f(fluidUniforms.vortexDir, 1.0);
      if (fluidUniforms.burnBoost !== null) {
        gl.uniform1f(fluidUniforms.burnBoost, 0.0);
      }
      if (fluidUniforms.openingBurn !== null) {
        gl.uniform1f(fluidUniforms.openingBurn, 1.0);
      }
      if (fluidUniforms.faLight !== null) {
        gl.uniform1f(fluidUniforms.faLight, 0.0);
      }
      if (fluidUniforms.faTextBurn !== null) {
        gl.uniform1f(fluidUniforms.faTextBurn, 0.0);
      }
      if (fluidUniforms.aphasiaPos !== null) {
        gl.uniform2f(fluidUniforms.aphasiaPos, 0.5, 0.5);
      }
      if (fluidUniforms.aphasiaBurst !== null) {
        gl.uniform1f(fluidUniforms.aphasiaBurst, 0.0);
      }
      if (fluidUniforms.relicPos !== null) {
        gl.uniform2f(fluidUniforms.relicPos, 0.5, 0.5);
      }
      if (fluidUniforms.relicVel !== null) {
        gl.uniform2f(fluidUniforms.relicVel, 0.0, 0.0);
      }
      if (fluidUniforms.relicPull !== null) {
        gl.uniform1f(fluidUniforms.relicPull, 0.0);
      }
      if (fluidUniforms.moonTear !== null) {
        gl.uniform4f(fluidUniforms.moonTear, 0.0, 0.0, 0.0, 0.0);
      }
      if (fluidUniforms.ripples !== null) {
        gl.uniform4fv(fluidUniforms.ripples, rippleUniformData);
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      fluidReadIdx = writeIdx;
      activeFluidTex = fluidTexs[fluidReadIdx];
    }
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  function loop(ts) {
    if (!running) {
      return;
    }
    rafId = global.requestAnimationFrame(loop);

    if (SOMNUS.state.paused) {
      lastTs = ts;
      return;
    }

    var rawDt = lastTs > 0 ? (ts - lastTs) * 0.001 : (1 / 60);
    lastTs = ts;
    var dt = SOMNUS.MATH.clamp(rawDt, 0, 0.05);
    if (rawDt > 0 && rawDt < 0.25) {
      AdaptiveQualityGovernor.sample(rawDt);
    }

    SOMNUS.tick(dt);
    update(dt);
    render();
  }

  function init() {
    if (!global.document) {
      return;
    }
    canvas = global.document.getElementById('gl-dream');
    overlayCanvasEl = global.document.getElementById('overlay-canvas');
    if (!canvas) {
      return;
    }
    var probe = SOMNUS.probeGPU(canvas);
    gl = probe.gl;
    bindGlobalEvents();
    if (gl) {
      buildPipeline();
    }
    resize();

    if (gl && worldProgram && darkroomProgram) {
      warmOpeningFluid();
      var g = SOMNUS.state.gpu;
      if (global.console && typeof global.console.info === 'function') {
        global.console.info(
          '[SOMNUS] WebGL2 DARKROOM OPTICS READY' +
          ' | FluidFBO: ' + fluidFboFormatLabel + ' (' + fluidWidth + 'x' + fluidHeight + ')' +
          ' | SceneFBO: ' + sceneFboFormatLabel + ' (' + fboWidth + 'x' + fboHeight + ')' +
          ' | FloatCap: ' + g.fboStrategy +
          ' | DPR: ' + SOMNUS.state.dpr.toFixed(2) + '/' + SOMNUS.state.maxDpr.toFixed(2) +
          ' | Size: ' + SOMNUS.state.width + 'x' + SOMNUS.state.height
        );
      }
      SOMNUS.tick(1 / 60);
      update(1 / 60);
      render();
    } else if (global.console && typeof global.console.warn === 'function') {
      global.console.warn('[SOMNUS] WebGL2 UNAVAILABLE OR SHADER FAILED');
    }
  }

  function start() {
    if (running || typeof global.requestAnimationFrame !== 'function') {
      return;
    }
    running = true;
    lastTs = 0;
    rafId = global.requestAnimationFrame(loop);
  }

  function stop() {
    running = false;
    if (rafId && typeof global.cancelAnimationFrame === 'function') {
      global.cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  SOMNUS.webglEngine = {
    isStub: false,
    stage: 16,
    init: init,
    start: start,
    stop: stop,
    resize: resize,
    update: update,
    render: render,
    clearFluid: clearFluid,
    clearFog: clearFog,
    getGL: function () {
      return gl;
    },
    getSceneTexture: function () {
      return sceneTex;
    },
    getFluidTexture: function () {
      return activeFluidTex;
    },
    getFluidFormat: function () {
      return fluidFboFormatLabel;
    },
    getQualityStatus: function () {
      return {
        avgFrameMs: AdaptiveQualityGovernor.avgFrameMs,
        qualityTier: AdaptiveQualityGovernor.qualityTier,
        sceneScale: AdaptiveQualityGovernor.sceneScale,
        volumetricSteps: AdaptiveQualityGovernor.volumetricSteps,
        volumetricStepsSmooth: AdaptiveQualityGovernor.volumetricStepsSmooth,
        fboWidth: fboWidth,
        fboHeight: fboHeight
      };
    },
    sampleGovernorForTest: function (rawDtSec) {
      AdaptiveQualityGovernor.sample(rawDtSec);
      return SOMNUS.webglEngine.getQualityStatus();
    },
    setGlyphTexture: function (tex) {
      activeGlyphTex = tex || null;
    },
    setFluidTexture: function (tex) {
      activeFluidTex = tex || null;
    },
    isReady: function () {
      return !!(gl && !contextLost && fluidProgram && worldProgram && darkroomProgram);
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
