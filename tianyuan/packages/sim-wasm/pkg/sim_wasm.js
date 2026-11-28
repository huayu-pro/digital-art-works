/* @ts-self-types="./sim_wasm.d.ts" */

export class CosmicClockHandle {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        CosmicClockHandleFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_cosmicclockhandle_free(ptr, 0);
    }
    /**
     * @param {number} delta_days
     * @returns {number}
     */
    advanceDays(delta_days) {
        const ret = wasm.cosmicclockhandle_advanceDays(this.__wbg_ptr, delta_days);
        return ret;
    }
    /**
     * @returns {Uint32Array}
     */
    binIndicesU32() {
        const ret = wasm.cosmicclockhandle_binIndicesU32(this.__wbg_ptr);
        var v1 = getArrayU32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * @returns {Uint32Array}
     */
    binMetaU32() {
        const ret = wasm.cosmicclockhandle_binMetaU32(this.__wbg_ptr);
        var v1 = getArrayU32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * @returns {number}
     */
    drainIntercalaryDrift() {
        const ret = wasm.cosmicclockhandle_drainIntercalaryDrift(this.__wbg_ptr);
        return ret;
    }
    /**
     * @returns {number}
     */
    get jdUt() {
        const ret = wasm.cosmicclockhandle_jdUt(this.__wbg_ptr);
        return ret;
    }
    /**
     * @param {number} jd_ut
     * @param {number} observer_lat_deg
     * @param {number} observer_lon_deg
     */
    constructor(jd_ut, observer_lat_deg, observer_lon_deg) {
        const ret = wasm.cosmicclockhandle_new(jd_ut, observer_lat_deg, observer_lon_deg);
        this.__wbg_ptr = ret;
        CosmicClockHandleFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    rebuildStarField() {
        wasm.cosmicclockhandle_rebuildStarField(this.__wbg_ptr);
    }
    /**
     * @param {number} jd_ut
     * @param {number} total_intercalary_drift
     */
    restoreState(jd_ut, total_intercalary_drift) {
        wasm.cosmicclockhandle_restoreState(this.__wbg_ptr, jd_ut, total_intercalary_drift);
    }
    /**
     * @param {number} jd_ut
     */
    setJdUt(jd_ut) {
        wasm.cosmicclockhandle_setJdUt(this.__wbg_ptr, jd_ut);
    }
    /**
     * @returns {string}
     */
    snapshotJson() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.cosmicclockhandle_snapshotJson(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * @returns {Float32Array}
     */
    starRecordsF32() {
        const ret = wasm.cosmicclockhandle_starRecordsF32(this.__wbg_ptr);
        var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * @returns {number}
     */
    get totalIntercalaryDrift() {
        const ret = wasm.cosmicclockhandle_totalIntercalaryDrift(this.__wbg_ptr);
        return ret;
    }
    /**
     * @returns {Float32Array}
     */
    xiuRaRadF32() {
        const ret = wasm.cosmicclockhandle_xiuRaRadF32(this.__wbg_ptr);
        var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
}
if (Symbol.dispose) CosmicClockHandle.prototype[Symbol.dispose] = CosmicClockHandle.prototype.free;

/**
 * @param {number} year
 * @param {number} month
 * @param {number} day
 * @param {number} hour
 * @param {number} minute
 * @param {number} second
 * @returns {number}
 */
export function datetimeToJd(year, month, day, hour, minute, second) {
    const ret = wasm.datetimeToJd(year, month, day, hour, minute, second);
    return ret;
}

/**
 * @param {number} rs
 * @param {number} r_obs
 * @returns {number}
 */
export function findCriticalImpactParameter(rs, r_obs) {
    const ret = wasm.findCriticalImpactParameter(rs, r_obs);
    return ret;
}

/**
 * @param {number} year
 * @param {number} target_lon_deg
 * @returns {number}
 */
export function findSolarTermJdUt(year, target_lon_deg) {
    const ret = wasm.findSolarTermJdUt(year, target_lon_deg);
    return ret;
}

/**
 * @param {number} jd_ut
 * @param {number} tz_lon_deg
 * @returns {string}
 */
export function ganzhiJson(jd_ut, tz_lon_deg) {
    let deferred1_0;
    let deferred1_1;
    try {
        const ret = wasm.ganzhiJson(jd_ut, tz_lon_deg);
        deferred1_0 = ret[0];
        deferred1_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
    }
}

/**
 * @param {number} fuxi_code
 * @returns {number}
 */
export function hexagramSquareCircleRoundTrip(fuxi_code) {
    const ret = wasm.hexagramSquareCircleRoundTrip(fuxi_code);
    return ret;
}

/**
 * @param {number} year
 * @returns {number}
 */
export function huangjiRoundTripYear(year) {
    const ret = wasm.huangjiRoundTripYear(year);
    return ret;
}

/**
 * Evaluate a batch of impact parameters with the exact 64-step RK4 reference matching
 * `schwarzschild_lensing.wgsl` (`4` f32 values per probe: `[b, deflectionRad, minROverRs, status]`).
 * @param {Float32Array | number[]} impact_params
 * @param {number} rs
 * @param {number} r_obs
 * @returns {Float32Array}
 */
export function integrateSchwarzschildBatch(impact_params, rs, r_obs) {
    const val2 = +rs;
    const val3 = +r_obs;
    const ptr0 = passArrayF32ToWasm0(impact_params, wasm.__wbindgen_malloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.integrateSchwarzschildBatch(ptr0, len0, val2, val3);
    var v4 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v4;
}

/**
 * @param {number} jd_ut
 * @returns {string}
 */
export function jdToDatetimeJson(jd_ut) {
    let deferred1_0;
    let deferred1_1;
    try {
        const ret = wasm.jdToDatetimeJson(jd_ut);
        deferred1_0 = ret[0];
        deferred1_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
    }
}

/**
 * @param {number} jd_ut
 * @param {number} lat_deg
 * @param {number} lon_deg
 * @returns {number}
 */
export function solarAltitudeDeg(jd_ut, lat_deg, lon_deg) {
    const ret = wasm.solarAltitudeDeg(jd_ut, lat_deg, lon_deg);
    return ret;
}

/**
 * @param {number} jd_ut
 * @returns {number}
 */
export function solarApparentLongitudeDeg(jd_ut) {
    const ret = wasm.solarApparentLongitudeDeg(jd_ut);
    return ret;
}

/**
 * @param {number} lambda_deg
 * @returns {number}
 */
export function solarTermIndex(lambda_deg) {
    const ret = wasm.solarTermIndex(lambda_deg);
    return ret >>> 0;
}

/**
 * @param {number} lambda_deg
 * @returns {string}
 */
export function solarTermName(lambda_deg) {
    let deferred1_0;
    let deferred1_1;
    try {
        const ret = wasm.solarTermName(lambda_deg);
        deferred1_0 = ret[0];
        deferred1_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
    }
}

/**
 * @returns {number}
 */
export function starCatalogCount() {
    const ret = wasm.starCatalogCount();
    return ret >>> 0;
}

/**
 * @param {string} zh_name
 * @param {number} jd_ut
 * @param {number} lat_deg
 * @param {number} lon_deg
 * @returns {string}
 */
export function starHorizontalJson(zh_name, jd_ut, lat_deg, lon_deg) {
    let deferred6_0;
    let deferred6_1;
    try {
        const val2 = +jd_ut;
        const val3 = +lat_deg;
        const val4 = +lon_deg;
        const ptr0 = passStringToWasm0(zh_name, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.starHorizontalJson(ptr0, len0, val2, val3, val4);
        var ptr5 = ret[0];
        var len5 = ret[1];
        if (ret[3]) {
            ptr5 = 0; len5 = 0;
            throw takeFromExternrefTable0(ret[2]);
        }
        deferred6_0 = ptr5;
        deferred6_1 = len5;
        return getStringFromWasm0(ptr5, len5);
    } finally {
        wasm.__wbindgen_free(deferred6_0, deferred6_1, 1);
    }
}
function __wbg_get_imports() {
    const import0 = {
        __proto__: null,
        __wbg___wbindgen_throw_4c88d8bf264fd984: function(arg0, arg1) {
            throw new Error(getStringFromWasm0(arg0, arg1));
        },
        __wbindgen_generic_0000000000000001: function(arg0, arg1) {
            // Cast intrinsic for `Ref(String) -> Externref`.
            const ret = getStringFromWasm0(arg0, arg1);
            return ret;
        },
        __wbindgen_init_externref_table: function() {
            const table = wasm.__wbindgen_externrefs;
            table.set(0, undefined);
            table.set(1024, undefined);
            table.set(1025, null);
            table.set(1026, true);
            table.set(1027, false);
        },
    };
    return {
        __proto__: null,
        "./sim_wasm_bg.js": import0,
    };
}

const CosmicClockHandleFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_cosmicclockhandle_free(ptr, 1));

function getArrayF32FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getFloat32ArrayMemory0().subarray(ptr / 4, ptr / 4 + len);
}

function getArrayU32FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getUint32ArrayMemory0().subarray(ptr / 4, ptr / 4 + len);
}

let cachedFloat32ArrayMemory0 = null;
function getFloat32ArrayMemory0() {
    if (cachedFloat32ArrayMemory0 === null || cachedFloat32ArrayMemory0.byteLength === 0) {
        cachedFloat32ArrayMemory0 = new Float32Array(wasm.memory.buffer);
    }
    return cachedFloat32ArrayMemory0;
}

function getStringFromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return decodeText(getUint8ArrayMemory0().subarray(ptr, ptr + len));
}

let cachedUint32ArrayMemory0 = null;
function getUint32ArrayMemory0() {
    if (cachedUint32ArrayMemory0 === null || cachedUint32ArrayMemory0.byteLength === 0) {
        cachedUint32ArrayMemory0 = new Uint32Array(wasm.memory.buffer);
    }
    return cachedUint32ArrayMemory0;
}

let cachedUint8ArrayMemory0 = null;
function getUint8ArrayMemory0() {
    if (cachedUint8ArrayMemory0 === null || cachedUint8ArrayMemory0.byteLength === 0) {
        cachedUint8ArrayMemory0 = new Uint8Array(wasm.memory.buffer);
    }
    return cachedUint8ArrayMemory0;
}

function passArrayF32ToWasm0(arg, malloc) {
    const ptr = malloc(arg.length * 4, 4) >>> 0;
    getFloat32ArrayMemory0().set(arg, ptr / 4);
    WASM_VECTOR_LEN = arg.length;
    return ptr;
}

function passStringToWasm0(arg, malloc, realloc) {
    if (realloc === undefined) {
        const buf = cachedTextEncoder.encode(arg);
        const ptr = malloc(buf.length, 1) >>> 0;
        getUint8ArrayMemory0().subarray(ptr, ptr + buf.length).set(buf);
        WASM_VECTOR_LEN = buf.length;
        return ptr;
    }

    let len = arg.length;
    let ptr = malloc(len, 1) >>> 0;

    const mem = getUint8ArrayMemory0();

    let offset = 0;

    for (; offset < len; offset++) {
        const code = arg.charCodeAt(offset);
        if (code > 0x7F) break;
        mem[ptr + offset] = code;
    }
    if (offset !== len) {
        if (offset !== 0) {
            arg = arg.slice(offset);
        }
        ptr = realloc(ptr, len, len = offset + arg.length * 3, 1) >>> 0;
        const view = getUint8ArrayMemory0().subarray(ptr + offset, ptr + len);
        const ret = cachedTextEncoder.encodeInto(arg, view);

        offset += ret.written;
        ptr = realloc(ptr, len, offset, 1) >>> 0;
    }

    WASM_VECTOR_LEN = offset;
    return ptr;
}

function takeFromExternrefTable0(idx) {
    const value = wasm.__wbindgen_externrefs.get(idx);
    wasm.__externref_table_dealloc(idx);
    return value;
}

let cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true });
cachedTextDecoder.decode();
const MAX_SAFARI_DECODE_BYTES = 2146435072;
let numBytesDecoded = 0;
function decodeText(bytes) {
    numBytesDecoded += bytes.length;
    if (numBytesDecoded >= MAX_SAFARI_DECODE_BYTES) {
        cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true });
        cachedTextDecoder.decode();
        numBytesDecoded = bytes.length;
    }
    return cachedTextDecoder.decode(bytes);
}

const cachedTextEncoder = new TextEncoder();

if (!('encodeInto' in cachedTextEncoder)) {
    cachedTextEncoder.encodeInto = function (arg, view) {
        const buf = cachedTextEncoder.encode(arg);
        view.set(buf);
        return {
            read: arg.length,
            written: buf.length
        };
    };
}

let WASM_VECTOR_LEN = 0;

let wasmModule, wasmInstance, wasm;
function __wbg_finalize_init(instance, module) {
    wasmInstance = instance;
    wasm = instance.exports;
    wasmModule = module;
    cachedFloat32ArrayMemory0 = null;
    cachedUint32ArrayMemory0 = null;
    cachedUint8ArrayMemory0 = null;
    wasm.__wbindgen_start();
    return wasm;
}

async function __wbg_load(module, imports) {
    if (typeof Response === 'function' && module instanceof Response) {
        if (!module.ok) {
            throw new Error(`failed to fetch Wasm: ${module.status} ${module.statusText} fetching '${module.url}'`);
        }

        if (typeof WebAssembly.instantiateStreaming === 'function') {
            try {
                return await WebAssembly.instantiateStreaming(module, imports);
            } catch (e) {
                const validResponse = expectedResponseType(module.type);

                if (validResponse && module.headers.get('Content-Type') !== 'application/wasm') {
                    console.warn("`WebAssembly.instantiateStreaming` failed because your server does not serve Wasm with `application/wasm` MIME type. Falling back to `WebAssembly.instantiate` which is slower. Original error:\n", e);

                } else { throw e; }
            }
        }

        const bytes = await module.arrayBuffer();
        return await WebAssembly.instantiate(bytes, imports);
    } else {
        const instance = await WebAssembly.instantiate(module, imports);

        if (instance instanceof WebAssembly.Instance) {
            return { instance, module };
        } else {
            return instance;
        }
    }

    function expectedResponseType(type) {
        switch (type) {
            case 'basic': case 'cors': case 'default': return true;
        }
        return false;
    }
}

function initSync(module) {
    if (wasm !== undefined) return wasm;


    if (module !== undefined) {
        if (Object.getPrototypeOf(module) === Object.prototype) {
            ({module} = module)
        } else {
            console.warn('using deprecated parameters for `initSync()`; pass a single object instead')
        }
    }

    const imports = __wbg_get_imports();
    if (!(module instanceof WebAssembly.Module)) {
        module = new WebAssembly.Module(module);
    }
    const instance = new WebAssembly.Instance(module, imports);
    return __wbg_finalize_init(instance, module);
}

let __wbg_init_promise;
async function __wbg_init(module_or_path) {
    if (wasm !== undefined) return wasm;
    if (__wbg_init_promise === undefined) {
        __wbg_init_promise = __wbg_init_once(module_or_path);
        __wbg_init_promise.catch(() => { __wbg_init_promise = undefined; });
    }
    return __wbg_init_promise;
}

async function __wbg_init_once(module_or_path) {

    if (module_or_path !== undefined) {
        if (Object.getPrototypeOf(module_or_path) === Object.prototype) {
            ({module_or_path} = module_or_path)
        } else {
            console.warn('using deprecated parameters for the initialization function; pass a single object instead')
        }
    }

    if (module_or_path === undefined) {
        module_or_path = new URL('sim_wasm_bg.wasm', import.meta.url);
    }
    const imports = __wbg_get_imports();

    if (typeof module_or_path === 'string' || (typeof Request === 'function' && module_or_path instanceof Request) || (typeof URL === 'function' && module_or_path instanceof URL)) {
        module_or_path = fetch(module_or_path);
    }

    const { instance, module } = await __wbg_load(await module_or_path, imports);

    return __wbg_finalize_init(instance, module);
}

export { initSync, __wbg_init as default };
