/* @ts-self-types="./vm_tianyuan16.d.ts" */

/**
 * Boxed WASM owner. RAM, heatmap and fault views are borrowed directly
 * from this allocation; JavaScript must rebuild typed views if WASM
 * linear memory is ever allowed to grow (this build does not grow it).
 */
export class TianyuanVmHandle {
    static __wrap(ptr) {
        const obj = Object.create(TianyuanVmHandle.prototype);
        obj.__wbg_ptr = ptr;
        TianyuanVmHandleFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        TianyuanVmHandleFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_tianyuanvmhandle_free(ptr, 0);
    }
    /**
     * @param {number} delta
     */
    addIntercalaryDrift(delta) {
        wasm.tianyuanvmhandle_addIntercalaryDrift(this.__wbg_ptr, delta);
    }
    /**
     * @returns {number}
     */
    get breakpointCount() {
        const ret = wasm.tianyuanvmhandle_breakpointCount(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    get breakpointHit() {
        const ret = wasm.tianyuanvmhandle_breakpointHit(this.__wbg_ptr);
        return ret;
    }
    /**
     * @returns {number}
     */
    captureStateToScratch() {
        const ret = wasm.tianyuanvmhandle_captureStateToScratch(this.__wbg_ptr);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] >>> 0;
    }
    clearAllBreakpoints() {
        wasm.tianyuanvmhandle_clearAllBreakpoints(this.__wbg_ptr);
    }
    /**
     * @param {number} address
     */
    clearBreakpoint(address) {
        wasm.tianyuanvmhandle_clearBreakpoint(this.__wbg_ptr, address);
    }
    /**
     * @returns {number}
     */
    get cpsr() {
        const ret = wasm.tianyuanvmhandle_cpsr(this.__wbg_ptr);
        return ret;
    }
    /**
     * @returns {bigint}
     */
    get cycles() {
        const ret = wasm.tianyuanvmhandle_cycles(this.__wbg_ptr);
        return BigInt.asUintN(64, ret);
    }
    /**
     * @param {number} address
     * @param {number} count
     * @returns {string}
     */
    disassembleRange(address, count) {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.tianyuanvmhandle_disassembleRange(this.__wbg_ptr, address, count);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * @returns {Uint8Array}
     */
    exportStateBytes() {
        const ret = wasm.tianyuanvmhandle_exportStateBytes(this.__wbg_ptr);
        if (ret[3]) {
            throw takeFromExternrefTable0(ret[2]);
        }
        var v1 = getArrayU8FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
        return v1;
    }
    /**
     * Pointer to the host-only Round 12 extended MMIO bank
     * (`0xF030..0xF04B`, 28 words). Not part of `views().ram`.
     * @returns {number}
     */
    extendedMmioPtr() {
        const ret = wasm.tianyuanvmhandle_extendedMmioPtr(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    extendedMmioWordLength() {
        const ret = wasm.tianyuanvmhandle_extendedMmioWordLength(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    get faultCells() {
        const ret = wasm.tianyuanvmhandle_faultCells(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    faultInfoAddress() {
        const ret = wasm.tianyuanvmhandle_faultInfoAddress(this.__wbg_ptr);
        return ret;
    }
    /**
     * @returns {number}
     */
    faultInfoCode() {
        const ret = wasm.tianyuanvmhandle_faultInfoCode(this.__wbg_ptr);
        return ret;
    }
    /**
     * @returns {number}
     */
    faultPtr() {
        const ret = wasm.tianyuanvmhandle_faultPtr(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {boolean}
     */
    get faulted() {
        const ret = wasm.tianyuanvmhandle_faulted(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * @returns {boolean}
     */
    get halted() {
        const ret = wasm.tianyuanvmhandle_halted(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * @param {number} address
     * @returns {boolean}
     */
    hasBreakpoint(address) {
        const ret = wasm.tianyuanvmhandle_hasBreakpoint(this.__wbg_ptr, address);
        return ret !== 0;
    }
    /**
     * @returns {number}
     */
    heatmapPtr() {
        const ret = wasm.tianyuanvmhandle_heatmapPtr(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @param {Uint8Array | number[]} bytes
     */
    importStateBytes(bytes) {
        const ptr0 = passArray8ToWasm0(bytes, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.tianyuanvmhandle_importStateBytes(this.__wbg_ptr, ptr0, len0);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * @param {number} address
     * @param {string} source
     * @returns {number}
     */
    injectAsm(address, source) {
        const val2 = +address;
        const ptr0 = passStringToWasm0(source, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.tianyuanvmhandle_injectAsm(this.__wbg_ptr, val2, ptr0, len0);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] >>> 0;
    }
    /**
     * @returns {number}
     */
    get intercalaryReservoir() {
        const ret = wasm.tianyuanvmhandle_intercalaryReservoir(this.__wbg_ptr);
        return ret;
    }
    /**
     * @returns {number}
     */
    get lastMeasureAddress() {
        const ret = wasm.tianyuanvmhandle_lastMeasureAddress(this.__wbg_ptr);
        return ret;
    }
    /**
     * @returns {number}
     */
    get lastMeasure() {
        const ret = wasm.tianyuanvmhandle_lastMeasure(this.__wbg_ptr);
        return ret;
    }
    /**
     * @returns {number}
     */
    loadBootKernel() {
        const ret = wasm.tianyuanvmhandle_loadBootKernel(this.__wbg_ptr);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] >>> 0;
    }
    /**
     * @returns {bigint}
     */
    get measureEvents() {
        const ret = wasm.tianyuanvmhandle_measureEvents(this.__wbg_ptr);
        return BigInt.asUintN(64, ret);
    }
    /**
     * @param {number} address
     * @param {number} value
     */
    patchWord(address, value) {
        const ret = wasm.tianyuanvmhandle_patchWord(this.__wbg_ptr, address, value);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * @returns {number}
     */
    get pc() {
        const ret = wasm.tianyuanvmhandle_pc(this.__wbg_ptr);
        return ret;
    }
    /**
     * @returns {string}
     */
    ramHashHex() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.tianyuanvmhandle_ramHashHex(this.__wbg_ptr);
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
    ramPtr() {
        const ret = wasm.tianyuanvmhandle_ramPtr(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Read a Round 12 extended register, or `-1` when out of window.
     * @param {number} address
     * @returns {number}
     */
    readExtendedWord(address) {
        const ret = wasm.tianyuanvmhandle_readExtendedWord(this.__wbg_ptr, address);
        return ret;
    }
    /**
     * @returns {number}
     */
    regsPtr() {
        const ret = wasm.tianyuanvmhandle_regsPtr(this.__wbg_ptr);
        return ret >>> 0;
    }
    reset() {
        wasm.tianyuanvmhandle_reset(this.__wbg_ptr);
    }
    restoreStateFromScratch() {
        const ret = wasm.tianyuanvmhandle_restoreStateFromScratch(this.__wbg_ptr);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    resumeFromBreakpoint() {
        wasm.tianyuanvmhandle_resumeFromBreakpoint(this.__wbg_ptr);
    }
    /**
     * @param {number} slot
     */
    rollbackCheckpoint(slot) {
        const ret = wasm.tianyuanvmhandle_rollbackCheckpoint(this.__wbg_ptr, slot);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * @param {number} slot
     */
    saveCheckpoint(slot) {
        const ret = wasm.tianyuanvmhandle_saveCheckpoint(this.__wbg_ptr, slot);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * @param {number} address
     */
    setBreakpoint(address) {
        wasm.tianyuanvmhandle_setBreakpoint(this.__wbg_ptr, address);
    }
    /**
     * @param {number} index
     * @param {number} value
     */
    setHostInput(index, value) {
        const ret = wasm.tianyuanvmhandle_setHostInput(this.__wbg_ptr, index, value);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * @param {number} pc
     */
    setPc(pc) {
        wasm.tianyuanvmhandle_setPc(this.__wbg_ptr, pc);
    }
    /**
     * @returns {number}
     */
    get sp() {
        const ret = wasm.tianyuanvmhandle_sp(this.__wbg_ptr);
        return ret;
    }
    /**
     * @returns {number}
     */
    stateScratchByteLength() {
        const ret = wasm.tianyuanvmhandle_stateScratchByteLength(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    stateScratchPtr() {
        const ret = wasm.tianyuanvmhandle_stateScratchPtr(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @param {number} n
     * @returns {number}
     */
    stepCycles(n) {
        const ret = wasm.tianyuanvmhandle_stepCycles(this.__wbg_ptr, n);
        return ret >>> 0;
    }
    /**
     * @returns {boolean}
     */
    stepOne() {
        const ret = wasm.tianyuanvmhandle_stepOne(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * @param {number} address
     * @returns {boolean}
     */
    toggleBreakpoint(address) {
        const ret = wasm.tianyuanvmhandle_toggleBreakpoint(this.__wbg_ptr, address);
        return ret !== 0;
    }
    /**
     * @param {number} address
     */
    triggerCrackleFault(address) {
        wasm.tianyuanvmhandle_triggerCrackleFault(this.__wbg_ptr, address);
    }
    /**
     * @param {number} vector
     * @param {number} address
     * @param {number} value
     * @returns {boolean}
     */
    triggerIrq(vector, address, value) {
        const ret = wasm.tianyuanvmhandle_triggerIrq(this.__wbg_ptr, vector, address, value);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] !== 0;
    }
    /**
     * @returns {bigint}
     */
    get waveEvents() {
        const ret = wasm.tianyuanvmhandle_waveEvents(this.__wbg_ptr);
        return BigInt.asUintN(64, ret);
    }
    /**
     * @returns {number}
     */
    wordLength() {
        const ret = wasm.tianyuanvmhandle_wordLength(this.__wbg_ptr);
        return ret >>> 0;
    }
}
if (Symbol.dispose) TianyuanVmHandle.prototype[Symbol.dispose] = TianyuanVmHandle.prototype.free;

/**
 * @param {string} source
 * @returns {Uint16Array}
 */
export function assembleSource(source) {
    const ptr0 = passStringToWasm0(source, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.assembleSource(ptr0, len0);
    if (ret[3]) {
        throw takeFromExternrefTable0(ret[2]);
    }
    var v2 = getArrayU16FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 2, 2);
    return v2;
}

/**
 * @returns {TianyuanVmHandle}
 */
export function createBlankVm() {
    const ret = wasm.createBlankVm();
    return TianyuanVmHandle.__wrap(ret);
}

/**
 * @returns {TianyuanVmHandle}
 */
export function createBootVm() {
    const ret = wasm.createBootVm();
    if (ret[2]) {
        throw takeFromExternrefTable0(ret[1]);
    }
    return TianyuanVmHandle.__wrap(ret[0]);
}

/**
 * Deterministic PCG64 cross-language vector source for Born-rule sampling parity.
 * @param {bigint} seed
 * @param {number} count
 * @returns {BigUint64Array}
 */
export function pcg64Words(seed, count) {
    const ret = wasm.pcg64Words(seed, count);
    var v1 = getArrayU64FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 8, 8);
    return v1;
}

/**
 * Rust-owned ABI snapshot consumed by the TypeScript runtime-layout test.
 * This is a cold-path serialization; VM execution never allocates it.
 * @returns {string}
 */
export function sharedAbiSnapshot() {
    let deferred1_0;
    let deferred1_1;
    try {
        const ret = wasm.sharedAbiSnapshot();
        deferred1_0 = ret[0];
        deferred1_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
    }
}

/**
 * Deterministic cross-language vector source. The same SplitMix64 seed
 * expansion and generator transition are implemented in TypeScript.
 * @param {bigint} seed
 * @param {number} count
 * @returns {BigUint64Array}
 */
export function xoshiroWords(seed, count) {
    const ret = wasm.xoshiroWords(seed, count);
    var v1 = getArrayU64FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 8, 8);
    return v1;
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
        "./vm_tianyuan16_bg.js": import0,
    };
}

const TianyuanVmHandleFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_tianyuanvmhandle_free(ptr, 1));

function getArrayU16FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getUint16ArrayMemory0().subarray(ptr / 2, ptr / 2 + len);
}

function getArrayU64FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getBigUint64ArrayMemory0().subarray(ptr / 8, ptr / 8 + len);
}

function getArrayU8FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getUint8ArrayMemory0().subarray(ptr / 1, ptr / 1 + len);
}

let cachedBigUint64ArrayMemory0 = null;
function getBigUint64ArrayMemory0() {
    if (cachedBigUint64ArrayMemory0 === null || cachedBigUint64ArrayMemory0.byteLength === 0) {
        cachedBigUint64ArrayMemory0 = new BigUint64Array(wasm.memory.buffer);
    }
    return cachedBigUint64ArrayMemory0;
}

function getStringFromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return decodeText(getUint8ArrayMemory0().subarray(ptr, ptr + len));
}

let cachedUint16ArrayMemory0 = null;
function getUint16ArrayMemory0() {
    if (cachedUint16ArrayMemory0 === null || cachedUint16ArrayMemory0.byteLength === 0) {
        cachedUint16ArrayMemory0 = new Uint16Array(wasm.memory.buffer);
    }
    return cachedUint16ArrayMemory0;
}

let cachedUint8ArrayMemory0 = null;
function getUint8ArrayMemory0() {
    if (cachedUint8ArrayMemory0 === null || cachedUint8ArrayMemory0.byteLength === 0) {
        cachedUint8ArrayMemory0 = new Uint8Array(wasm.memory.buffer);
    }
    return cachedUint8ArrayMemory0;
}

function passArray8ToWasm0(arg, malloc) {
    const ptr = malloc(arg.length * 1, 1) >>> 0;
    getUint8ArrayMemory0().set(arg, ptr / 1);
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
    cachedBigUint64ArrayMemory0 = null;
    cachedUint16ArrayMemory0 = null;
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
        module_or_path = new URL('vm_tianyuan16_bg.wasm', import.meta.url);
    }
    const imports = __wbg_get_imports();

    if (typeof module_or_path === 'string' || (typeof Request === 'function' && module_or_path instanceof Request) || (typeof URL === 'function' && module_or_path instanceof URL)) {
        module_or_path = fetch(module_or_path);
    }

    const { instance, module } = await __wbg_load(await module_or_path, imports);

    return __wbg_finalize_init(instance, module);
}

export { initSync, __wbg_init as default };
