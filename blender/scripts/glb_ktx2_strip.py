"""
Post-export optimizer for Blender 5.3 KTX2 (`KHR_texture_basisu`) glTF binaries (.glb).

1. Generates full mipmap chains (`levelCount = log2(max(w, h)) + 1`) for every single-level
   KTX2 texture using Blender 5.3's bundled `libktx.dylib`:
   - sRGB color textures: linear-space 2x2 box downsampling -> ETC1S (`sRGB`)
   - Tangent-space normal maps: unpacked [-1, 1] 2x2 average + unit re-normalization -> UASTC + Zstd (`UNORM`)
   - Linear ORM data maps: linear 2x2 box downsampling -> UASTC + Zstd (`UNORM`)
   - Sets `LINEAR_MIPMAP_LINEAR` (9987) sampler filtering on all mipmapped textures.
2. Strips redundant PNG/WebP fallback images whenever `KHR_texture_basisu` provides KTX2.
3. Strips globally-constant rest-pose animation channels (any `(node, path)` that stays constant
   at its node rest TRS across EVERY clip in the GLB, preserving cross-clip bone-set parity for
   Three.js `AnimationMixer` crossfades and procedural overlays) and deduplicates identical
   animation time/constant accessors.
4. Applies `KHR_mesh_quantization` to base primitive `NORMAL`/`TANGENT` (`INT16` norm, stride 8)
   and `[0, 1]` `TEXCOORD_0` (`UINT16` norm, stride 4) while keeping `POSITION`, `JOINTS_0`,
   `WEIGHTS_0`, and morph targets exact `float32`/`uint`.
5. Enables hardware backface culling (`doubleSided: false`) automatically on materials used
   exclusively by topologically closed, outward-wound (`signedVol > 0`, `0` welded boundary edges)
   opaque meshes — cutting GPU fragment rasterization nearly in half while keeping single-sheet
   membranes and thin shells `doubleSided: true`.
6. Repacks the BIN chunk with strict 4-byte alignment and updates `extensionsUsed`/`extensionsRequired`.

Can be imported by `build_*.py` via `strip_ktx2_fallback_images(glb_path)` OR run standalone:
    /Applications/Blender.app/Contents/Resources/5.3/python/bin/python3.13 \\
        blender/scripts/glb_ktx2_strip.py public/assets/models/*.glb
"""

from __future__ import annotations

import ctypes
import hashlib
import json
import math
import os
import struct
import sys
from typing import Any

import numpy as np

GLB_MAGIC = 0x46546C67  # "glTF"
CHUNK_JSON = 0x4E4F534A  # "JSON"
CHUNK_BIN = 0x004E4942  # "BIN\0"
KTX2_MAGIC = b"\xabKTX 20\xbb\r\n\x1a\n"

VK_FORMAT_R8G8B8A8_UNORM = 37
VK_FORMAT_R8G8B8A8_SRGB = 43
KTX_TTF_RGBA32 = 13
KTX_TEXTURE_CREATE_ALLOC_STORAGE = 1
KTX_TEXTURE_CREATE_LOAD_IMAGE_DATA_BIT = 1
KTX_PACK_UASTC_LEVEL_DEFAULT = 2

GLTF_NEAREST_MIPMAP_LINEAR = 9986
GLTF_LINEAR_MIPMAP_LINEAR = 9987
GLTF_LINEAR = 9729

COMPONENT_SIZES: dict[int, int] = {
    5120: 1,
    5121: 1,
    5122: 2,
    5123: 2,
    5125: 4,
    5126: 4,
}
COMPONENT_NP_DTYPES: dict[int, Any] = {
    5120: np.int8,
    5121: np.uint8,
    5122: np.int16,
    5123: np.uint16,
    5125: np.uint32,
    5126: np.float32,
}
TYPE_COUNTS: dict[str, int] = {
    "SCALAR": 1,
    "VEC2": 2,
    "VEC3": 3,
    "VEC4": 4,
    "MAT2": 4,
    "MAT3": 9,
    "MAT4": 16,
}


class _KtxTextureCreateInfo(ctypes.Structure):
    _fields_ = [
        ("glInternalformat", ctypes.c_uint32),
        ("vkFormat", ctypes.c_uint32),
        ("pDfd", ctypes.c_void_p),
        ("baseWidth", ctypes.c_uint32),
        ("baseHeight", ctypes.c_uint32),
        ("baseDepth", ctypes.c_uint32),
        ("numDimensions", ctypes.c_uint32),
        ("numLevels", ctypes.c_uint32),
        ("numLayers", ctypes.c_uint32),
        ("numFaces", ctypes.c_uint32),
        ("isArray", ctypes.c_uint8),
        ("generateMipmaps", ctypes.c_uint8),
    ]


class _KtxBasisParams(ctypes.Structure):
    _fields_ = [
        ("structSize", ctypes.c_uint32),
        ("uastc", ctypes.c_uint8),
        ("verbose", ctypes.c_uint8),
        ("noSSE", ctypes.c_uint8),
        ("threadCount", ctypes.c_uint32),
        ("compressionLevel", ctypes.c_uint32),
        ("qualityLevel", ctypes.c_uint32),
        ("maxEndpoints", ctypes.c_uint32),
        ("endpointRDOThreshold", ctypes.c_float),
        ("maxSelectors", ctypes.c_uint32),
        ("selectorRDOThreshold", ctypes.c_float),
        ("inputSwizzle", ctypes.c_char * 4),
        ("normalMap", ctypes.c_uint8),
        ("separateRGToRGB_A", ctypes.c_uint8),
        ("preSwizzle", ctypes.c_uint8),
        ("noEndpointRDO", ctypes.c_uint8),
        ("noSelectorRDO", ctypes.c_uint8),
        ("uastcFlags", ctypes.c_uint32),
        ("uastcRDO", ctypes.c_uint8),
        ("uastcRDOQualityScalar", ctypes.c_float),
        ("uastcRDODictSize", ctypes.c_uint32),
        ("uastcRDOMaxSmoothBlockErrorScale", ctypes.c_float),
        ("uastcRDOMaxSmoothBlockStdDev", ctypes.c_float),
        ("uastcRDODontFavorSimplerModes", ctypes.c_uint8),
        ("uastcRDONoMultithreading", ctypes.c_uint8),
    ]


_LIBKTX_CACHE: tuple[ctypes.CDLL, ctypes.CDLL] | None = None


def _load_libktx() -> tuple[ctypes.CDLL, ctypes.CDLL] | None:
    global _LIBKTX_CACHE
    if _LIBKTX_CACHE is not None:
        return _LIBKTX_CACHE

    candidates = [
        "/Applications/Blender.app/Contents/Resources/lib/libktx.dylib",
        os.path.join(os.path.dirname(sys.executable), "..", "..", "..", "lib", "libktx.dylib"),
    ]
    lib_path = next((p for p in candidates if os.path.isfile(p)), None)
    if lib_path is None:
        return None

    lib = ctypes.CDLL(os.path.realpath(lib_path))
    lib.ktxTexture2_CreateFromMemory.argtypes = [
        ctypes.c_void_p,
        ctypes.c_size_t,
        ctypes.c_uint32,
        ctypes.POINTER(ctypes.c_void_p),
    ]
    lib.ktxTexture2_CreateFromMemory.restype = ctypes.c_int
    lib.ktxTexture2_TranscodeBasis.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_uint32]
    lib.ktxTexture2_TranscodeBasis.restype = ctypes.c_int
    lib.ktxTexture_GetData.argtypes = [ctypes.c_void_p]
    lib.ktxTexture_GetData.restype = ctypes.c_void_p
    lib.ktxTexture2_GetImageOffset.argtypes = [
        ctypes.c_void_p,
        ctypes.c_uint32,
        ctypes.c_uint32,
        ctypes.c_uint32,
        ctypes.POINTER(ctypes.c_size_t),
    ]
    lib.ktxTexture2_GetImageOffset.restype = ctypes.c_int
    lib.ktxTexture2_GetImageSize.argtypes = [ctypes.c_void_p, ctypes.c_uint32]
    lib.ktxTexture2_GetImageSize.restype = ctypes.c_size_t
    lib.ktxTexture2_Destroy.argtypes = [ctypes.c_void_p]
    lib.ktxTexture2_Create.argtypes = [
        ctypes.POINTER(_KtxTextureCreateInfo),
        ctypes.c_int,
        ctypes.POINTER(ctypes.c_void_p),
    ]
    lib.ktxTexture2_Create.restype = ctypes.c_int
    lib.ktxTexture2_SetImageFromMemory.argtypes = [
        ctypes.c_void_p,
        ctypes.c_uint32,
        ctypes.c_uint32,
        ctypes.c_uint32,
        ctypes.c_void_p,
        ctypes.c_size_t,
    ]
    lib.ktxTexture2_SetImageFromMemory.restype = ctypes.c_int
    lib.ktxTexture2_CompressBasisEx.argtypes = [ctypes.c_void_p, ctypes.POINTER(_KtxBasisParams)]
    lib.ktxTexture2_CompressBasisEx.restype = ctypes.c_int
    lib.ktxTexture2_DeflateZstd.argtypes = [ctypes.c_void_p, ctypes.c_uint32]
    lib.ktxTexture2_DeflateZstd.restype = ctypes.c_int
    lib.ktxTexture2_WriteToMemory.argtypes = [
        ctypes.c_void_p,
        ctypes.POINTER(ctypes.c_void_p),
        ctypes.POINTER(ctypes.c_size_t),
    ]
    lib.ktxTexture2_WriteToMemory.restype = ctypes.c_int

    libc = ctypes.CDLL(None)
    libc.free.argtypes = [ctypes.c_void_p]
    _LIBKTX_CACHE = (lib, libc)
    return _LIBKTX_CACHE


def _srgb_to_linear(u8_rgb: np.ndarray) -> np.ndarray:
    x = u8_rgb.astype(np.float32) * (1.0 / 255.0)
    return np.where(x <= 0.04045, x / 12.92, np.power((x + 0.055) / 1.055, 2.4))


def _linear_to_srgb_u8(lin_rgb: np.ndarray) -> np.ndarray:
    x = np.clip(lin_rgb, 0.0, 1.0)
    srgb = np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(x, 1.0 / 2.4) - 0.055)
    return np.clip(np.rint(srgb * 255.0), 0.0, 255.0).astype(np.uint8)


def _downsample_rgba_2x(img: np.ndarray, role: str) -> np.ndarray:
    h, w, _ = img.shape
    nh = max(1, h >> 1)
    nw = max(1, w >> 1)

    # Pad odd dimensions cleanly before 2x2 block reduction
    src = img
    if h > 1 and (h & 1):
        src = np.concatenate([src, src[-1:, :, :]], axis=0)
    if w > 1 and (w & 1):
        src = np.concatenate([src, src[:, -1:, :]], axis=1)
    sh, sw, _ = src.shape
    fh = sh // nh
    fw = sw // nw

    if role == "color":
        lin_rgb = _srgb_to_linear(src[..., :3]).reshape(nh, fh, nw, fw, 3).mean(axis=(1, 3))
        alpha = src[..., 3].astype(np.float32).reshape(nh, fh, nw, fw).mean(axis=(1, 3))
        out = np.empty((nh, nw, 4), dtype=np.uint8)
        out[..., :3] = _linear_to_srgb_u8(lin_rgb)
        out[..., 3] = np.clip(np.rint(alpha), 0.0, 255.0).astype(np.uint8)
        return out

    if role == "normal":
        # Unpack tangent-space normal [0, 255] -> [-1, 1], average, and re-normalize to unit length
        n_xyz = src[..., :3].astype(np.float32) * (2.0 / 255.0) - 1.0
        avg = n_xyz.reshape(nh, fh, nw, fw, 3).mean(axis=(1, 3))
        length = np.linalg.norm(avg, axis=-1, keepdims=True)
        safe_len = np.where(length > 1e-5, length, 1.0)
        unit = np.where(length > 1e-5, avg / safe_len, np.array([0.0, 0.0, 1.0], dtype=np.float32))
        out = np.empty((nh, nw, 4), dtype=np.uint8)
        out[..., :3] = np.clip(np.rint((unit * 0.5 + 0.5) * 255.0), 0.0, 255.0).astype(np.uint8)
        out[..., 3] = 255
        return out

    # Linear ORM / metallic-roughness / data texture
    avg_rgba = src.astype(np.float32).reshape(nh, fh, nw, fw, 4).mean(axis=(1, 3))
    return np.clip(np.rint(avg_rgba), 0.0, 255.0).astype(np.uint8)


def _decode_ktx2_level0_rgba(ktx_bytes: bytes) -> tuple[np.ndarray, int, int, int] | None:
    loaded = _load_libktx()
    if loaded is None or len(ktx_bytes) < 80 or ktx_bytes[:12] != KTX2_MAGIC:
        return None
    lib, _ = loaded
    _vk, _ts, w, h, _d, _layers, _faces, levels, sc = struct.unpack_from("<IIIIIIIII", ktx_bytes, 12)
    if w < 4 or h < 4 or levels > 1:
        return None

    tex = ctypes.c_void_p()
    err = lib.ktxTexture2_CreateFromMemory(
        ktx_bytes, len(ktx_bytes), KTX_TEXTURE_CREATE_LOAD_IMAGE_DATA_BIT, ctypes.byref(tex)
    )
    if err != 0:
        return None
    try:
        err = lib.ktxTexture2_TranscodeBasis(tex, KTX_TTF_RGBA32, 0)
        if err != 0:
            return None
        data_ptr = lib.ktxTexture_GetData(tex)
        offset = ctypes.c_size_t(0)
        err = lib.ktxTexture2_GetImageOffset(tex, 0, 0, 0, ctypes.byref(offset))
        if err != 0 or not data_ptr:
            return None
        img_size = lib.ktxTexture2_GetImageSize(tex, 0)
        raw_rgba = ctypes.string_at(data_ptr + offset.value, img_size)
        arr = np.frombuffer(raw_rgba, dtype=np.uint8).reshape((h, w, 4)).copy()
        return arr, w, h, sc
    finally:
        lib.ktxTexture2_Destroy(tex)


def _encode_mipmapped_ktx2(rgba_lvl0: np.ndarray, role: str, use_uastc: bool) -> bytes:
    loaded = _load_libktx()
    if loaded is None:
        raise RuntimeError("libktx.dylib unavailable")
    lib, libc = loaded
    h, w, _ = rgba_lvl0.shape
    num_levels = int(math.log2(max(w, h))) + 1

    ci = _KtxTextureCreateInfo()
    ci.vkFormat = VK_FORMAT_R8G8B8A8_SRGB if role == "color" else VK_FORMAT_R8G8B8A8_UNORM
    ci.baseWidth = w
    ci.baseHeight = h
    ci.baseDepth = 1
    ci.numDimensions = 2
    ci.numLevels = num_levels
    ci.numLayers = 1
    ci.numFaces = 1
    ci.isArray = 0
    ci.generateMipmaps = 0

    tex = ctypes.c_void_p()
    err = lib.ktxTexture2_Create(ctypes.byref(ci), KTX_TEXTURE_CREATE_ALLOC_STORAGE, ctypes.byref(tex))
    if err != 0:
        raise RuntimeError(f"ktxTexture2_Create failed: {err}")

    try:
        cur = np.ascontiguousarray(rgba_lvl0, dtype=np.uint8)
        for lvl in range(num_levels):
            err = lib.ktxTexture2_SetImageFromMemory(tex, lvl, 0, 0, cur.ctypes.data, cur.nbytes)
            if err != 0:
                raise RuntimeError(f"ktxTexture2_SetImageFromMemory(lvl={lvl}) failed: {err}")
            if lvl + 1 < num_levels:
                cur = np.ascontiguousarray(_downsample_rgba_2x(cur, role), dtype=np.uint8)

        bp = _KtxBasisParams()
        bp.structSize = ctypes.sizeof(_KtxBasisParams)
        bp.uastc = 1 if use_uastc else 0
        bp.threadCount = 4
        bp.compressionLevel = 2
        bp.qualityLevel = 128
        bp.normalMap = 1 if (role == "normal" and not use_uastc) else 0
        bp.uastcFlags = KTX_PACK_UASTC_LEVEL_DEFAULT
        if use_uastc:
            # Standard Khronos BasisU RDO optimizes UASTC blocks for Zstd supercompression
            # (~30-40% smaller normal/ORM maps with virtually identical visual fidelity)
            bp.uastcRDO = 1
            bp.uastcRDOQualityScalar = 1.0 if role == "normal" else 1.25
            bp.uastcRDODictSize = 32768
            bp.uastcRDOMaxSmoothBlockErrorScale = 10.0
            bp.uastcRDOMaxSmoothBlockStdDev = 18.0
        err = lib.ktxTexture2_CompressBasisEx(tex, ctypes.byref(bp))
        if err != 0:
            raise RuntimeError(f"ktxTexture2_CompressBasisEx failed: {err}")

        if use_uastc:
            err = lib.ktxTexture2_DeflateZstd(tex, 15)
            if err != 0:
                raise RuntimeError(f"ktxTexture2_DeflateZstd failed: {err}")

        out_ptr = ctypes.c_void_p()
        out_len = ctypes.c_size_t(0)
        err = lib.ktxTexture2_WriteToMemory(tex, ctypes.byref(out_ptr), ctypes.byref(out_len))
        if err != 0:
            raise RuntimeError(f"ktxTexture2_WriteToMemory failed: {err}")
        try:
            return ctypes.string_at(out_ptr.value, out_len.value)
        finally:
            libc.free(out_ptr)
    finally:
        lib.ktxTexture2_Destroy(tex)


def _infer_image_roles(gltf: dict[str, Any]) -> dict[int, str]:
    """Map each glTF image index to 'normal', 'data', or 'color' based on material texture slots."""
    textures = gltf.get("textures", [])

    def tex_to_img(tex_idx: int) -> int | None:
        if not (0 <= tex_idx < len(textures)):
            return None
        tex = textures[tex_idx]
        exts = tex.get("extensions") or {}
        basisu = exts.get("KHR_texture_basisu")
        if isinstance(basisu, dict) and isinstance(basisu.get("source"), int):
            return basisu["source"]
        src = tex.get("source")
        return src if isinstance(src, int) else None

    roles: dict[int, str] = {}
    for mat in gltf.get("materials", []):
        pbr = mat.get("pbrMetallicRoughness") or {}
        if isinstance(pbr.get("baseColorTexture"), dict):
            img_idx = tex_to_img(pbr["baseColorTexture"]["index"])
            if img_idx is not None:
                roles.setdefault(img_idx, "color")
        if isinstance(mat.get("emissiveTexture"), dict):
            img_idx = tex_to_img(mat["emissiveTexture"]["index"])
            if img_idx is not None:
                roles.setdefault(img_idx, "color")
        if isinstance(mat.get("normalTexture"), dict):
            img_idx = tex_to_img(mat["normalTexture"]["index"])
            if img_idx is not None:
                roles[img_idx] = "normal"
        if isinstance(pbr.get("metallicRoughnessTexture"), dict):
            img_idx = tex_to_img(pbr["metallicRoughnessTexture"]["index"])
            if img_idx is not None and roles.get(img_idx) != "normal":
                roles[img_idx] = "data"
        if isinstance(mat.get("occlusionTexture"), dict):
            img_idx = tex_to_img(mat["occlusionTexture"]["index"])
            if img_idx is not None and roles.get(img_idx) != "normal":
                roles[img_idx] = "data"
        exts = mat.get("extensions") or {}
        cc = exts.get("KHR_materials_clearcoat")
        if isinstance(cc, dict):
            for slot in ("clearcoatNormalTexture",):
                if isinstance(cc.get(slot), dict):
                    img_idx = tex_to_img(cc[slot]["index"])
                    if img_idx is not None:
                        roles[img_idx] = "normal"
            for slot in ("clearcoatTexture", "clearcoatRoughnessTexture"):
                if isinstance(cc.get(slot), dict):
                    img_idx = tex_to_img(cc[slot]["index"])
                    if img_idx is not None and roles.get(img_idx) != "normal":
                        roles[img_idx] = "data"
    return roles


def _read_accessor_array(gltf: dict[str, Any], bin_data: bytes, acc_idx: int) -> np.ndarray | None:
    acc = gltf["accessors"][acc_idx]
    if "sparse" in acc or "bufferView" not in acc:
        return None
    bv = gltf["bufferViews"][acc["bufferView"]]
    comp_type = acc["componentType"]
    dtype = COMPONENT_NP_DTYPES.get(comp_type)
    ncomp = TYPE_COUNTS.get(acc["type"], 0)
    if dtype is None or ncomp == 0:
        return None
    count = acc["count"]
    byte_offset = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    byte_stride = bv.get("byteStride")
    elem_bytes = COMPONENT_SIZES[comp_type] * ncomp
    if byte_stride and byte_stride != elem_bytes:
        out = np.empty((count, ncomp), dtype=dtype)
        for i in range(count):
            off = byte_offset + i * byte_stride
            out[i] = np.frombuffer(bin_data, dtype=dtype, count=ncomp, offset=off)
        return out
    flat = np.frombuffer(bin_data, dtype=dtype, count=count * ncomp, offset=byte_offset)
    return flat.reshape((count, ncomp)) if ncomp > 1 else flat


def _is_channel_constant_at_rest(
    values: np.ndarray,
    node: dict[str, Any],
    path: str,
    eps: float = 1e-4,
) -> bool:
    if values.size == 0:
        return False
    # First confirm all keyframes in the channel are effectively identical
    v0 = values[0]
    if path == "rotation":
        # Quaternions q and -q represent identical rotations; align signs before spread check
        dots = np.sum(values * v0, axis=-1, keepdims=True)
        aligned = np.where(dots < 0.0, -values, values)
        if float(np.max(np.abs(aligned - v0))) > eps:
            return False
        rest = np.array(node.get("rotation", [0.0, 0.0, 0.0, 1.0]), dtype=np.float32)
        dot_rest = float(abs(np.dot(v0, rest)))
        return dot_rest >= 1.0 - 1e-5
    if float(np.max(np.abs(values - v0))) > eps:
        return False
    if path == "translation":
        rest = np.array(node.get("translation", [0.0, 0.0, 0.0]), dtype=np.float32)
        return float(np.max(np.abs(v0 - rest))) <= eps
    if path == "scale":
        rest = np.array(node.get("scale", [1.0, 1.0, 1.0]), dtype=np.float32)
        return float(np.max(np.abs(v0 - rest))) <= eps
    return False


def _optimize_animations(gltf: dict[str, Any], bin_data: bytes) -> tuple[int, int, int]:
    """Strip globally-constant rest-pose animation channels and deduplicate identical animation accessors.

    A `(node, path)` pair is stripped ONLY when it is constant at the node's rest TRS across
    EVERY animation clip in the GLB. This strictly preserves cross-clip bone-set consistency
    (`clipRotBoneSets`) so Three.js `AnimationMixer` crossfades never stick on any animated bone.

    Returns (stripped_channels, kept_channels, deduped_accessors).
    """
    animations = gltf.get("animations")
    if not animations:
        return 0, 0, 0
    nodes = gltf.get("nodes", [])

    # 1. Mark every (node, path) that varies OR deviates from rest pose in ANY clip
    animated_pairs: set[tuple[int, str]] = set()
    all_pairs: set[tuple[int, str]] = set()
    for anim in animations:
        samplers = anim.get("samplers", [])
        for ch in anim.get("channels", []):
            target = ch.get("target") or {}
            node_idx = target.get("node")
            path = target.get("path")
            if not isinstance(node_idx, int) or not isinstance(path, str):
                continue
            key = (node_idx, path)
            all_pairs.add(key)
            if path == "weights":
                animated_pairs.add(key)
                continue
            if key in animated_pairs:
                continue
            samp = samplers[ch["sampler"]]
            out_acc = gltf["accessors"][samp["output"]]
            if out_acc.get("componentType") != 5126 or out_acc.get("normalized"):
                animated_pairs.add(key)
                continue
            vals = _read_accessor_array(gltf, bin_data, samp["output"])
            if vals is None or node_idx >= len(nodes):
                animated_pairs.add(key)
                continue
            if not _is_channel_constant_at_rest(vals, nodes[node_idx], path):
                animated_pairs.add(key)

    strippable_pairs = all_pairs - animated_pairs
    stripped_channels = 0
    kept_channels = 0

    for anim in animations:
        old_samplers = anim.get("samplers", [])
        new_channels = []
        new_samplers = []
        sampler_remap: dict[int, int] = {}

        for ch in anim.get("channels", []):
            target = ch.get("target") or {}
            node_idx = target.get("node")
            path = target.get("path")
            if isinstance(node_idx, int) and isinstance(path, str) and (node_idx, path) in strippable_pairs:
                stripped_channels += 1
                continue
            old_si = ch["sampler"]
            if old_si not in sampler_remap:
                sampler_remap[old_si] = len(new_samplers)
                new_samplers.append(dict(old_samplers[old_si]))
            new_ch = dict(ch)
            new_ch["sampler"] = sampler_remap[old_si]
            new_channels.append(new_ch)
            kept_channels += 1

        anim["channels"] = new_channels
        anim["samplers"] = new_samplers

    # 2. Deduplicate identical animation input/output accessors (shared time arrays & repeated constant keys)
    #    Keep `input` and `output` namespaces separate so input accessors always retain glTF-required `min`/`max`.
    accessors = gltf.get("accessors", [])
    buffer_views = gltf.get("bufferViews", [])
    canonical_input: dict[bytes, int] = {}
    canonical_output: dict[bytes, int] = {}
    acc_remap_input: dict[int, int] = {}
    acc_remap_output: dict[int, int] = {}
    deduped = 0

    def dedup_accessor(acc_idx: int, is_input: bool) -> int:
        nonlocal deduped
        remap = acc_remap_input if is_input else acc_remap_output
        canonical = canonical_input if is_input else canonical_output
        if acc_idx in remap:
            return remap[acc_idx]
        acc = accessors[acc_idx]
        if "sparse" in acc or "bufferView" not in acc:
            remap[acc_idx] = acc_idx
            return acc_idx
        bv = buffer_views[acc["bufferView"]]
        if bv.get("byteStride"):
            remap[acc_idx] = acc_idx
            return acc_idx
        comp_sz = COMPONENT_SIZES.get(acc["componentType"], 0)
        ncomp = TYPE_COUNTS.get(acc["type"], 0)
        byte_len = acc["count"] * comp_sz * ncomp
        off = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
        payload = bin_data[off : off + byte_len]
        has_bounds = "min" in acc and "max" in acc
        h = hashlib.blake2b(digest_size=16)
        h.update(
            f"{acc['componentType']}:{acc['type']}:{acc['count']}:{acc.get('normalized', False)}:{has_bounds}:".encode()
        )
        h.update(payload)
        key = h.digest()
        existing = canonical.get(key)
        if existing is not None:
            remap[acc_idx] = existing
            if existing != acc_idx:
                deduped += 1
            return existing
        canonical[key] = acc_idx
        remap[acc_idx] = acc_idx
        return acc_idx

    for anim in animations:
        for samp in anim.get("samplers", []):
            samp["input"] = dedup_accessor(samp["input"], True)
            samp["output"] = dedup_accessor(samp["output"], False)

    return stripped_channels, kept_channels, deduped


def _compact_unused_accessors(gltf: dict[str, Any]) -> None:
    """Remove unreferenced accessors (e.g. from stripped animation channels) and remap all references."""
    accessors = gltf.get("accessors", [])
    if not accessors:
        return
    used: set[int] = set()
    for mesh in gltf.get("meshes", []):
        for prim in mesh.get("primitives", []):
            if isinstance(prim.get("indices"), int):
                used.add(prim["indices"])
            for idx in (prim.get("attributes") or {}).values():
                if isinstance(idx, int):
                    used.add(idx)
            for tgt in prim.get("targets", []):
                for idx in tgt.values():
                    if isinstance(idx, int):
                        used.add(idx)
    for skin in gltf.get("skins", []):
        if isinstance(skin.get("inverseBindMatrices"), int):
            used.add(skin["inverseBindMatrices"])
    for anim in gltf.get("animations", []):
        for samp in anim.get("samplers", []):
            if isinstance(samp.get("input"), int):
                used.add(samp["input"])
            if isinstance(samp.get("output"), int):
                used.add(samp["output"])

    if len(used) == len(accessors):
        return

    remap: dict[int, int] = {}
    new_accessors = []
    for old_idx, acc in enumerate(accessors):
        if old_idx in used:
            remap[old_idx] = len(new_accessors)
            new_accessors.append(acc)

    for mesh in gltf.get("meshes", []):
        for prim in mesh.get("primitives", []):
            if isinstance(prim.get("indices"), int):
                prim["indices"] = remap[prim["indices"]]
            for k, v in list((prim.get("attributes") or {}).items()):
                if isinstance(v, int):
                    prim["attributes"][k] = remap[v]
            for tgt in prim.get("targets", []):
                for k, v in list(tgt.items()):
                    if isinstance(v, int):
                        tgt[k] = remap[v]
    for skin in gltf.get("skins", []):
        if isinstance(skin.get("inverseBindMatrices"), int):
            skin["inverseBindMatrices"] = remap[skin["inverseBindMatrices"]]
    for anim in gltf.get("animations", []):
        for samp in anim.get("samplers", []):
            if isinstance(samp.get("input"), int):
                samp["input"] = remap[samp["input"]]
            if isinstance(samp.get("output"), int):
                samp["output"] = remap[samp["output"]]

    gltf["accessors"] = new_accessors


def _quantize_vertex_attributes(
    gltf: dict[str, Any],
    bin_data: bytes,
) -> tuple[dict[int, bytes], int]:
    """Apply KHR_mesh_quantization (INT16 normalized NORMAL/TANGENT, UINT16 normalized TEXCOORD_0)
    to base mesh primitive attributes while keeping POSITION, JOINTS_0, WEIGHTS_0, and morph targets
    as exact float32/uint for universal tool/QA/test compatibility.

    Returns (extra_bv_bytes_by_old_bv_index, quantized_accessor_count).
    Note: creates dedicated tightly-packed bufferViews for each quantized accessor so shared
    interleaved bufferViews are never corrupted.
    """
    accessors = gltf.get("accessors", [])
    buffer_views = gltf.get("bufferViews", [])
    if not accessors:
        return {}, 0

    # Track attribute roles per accessor; skip any accessor reused across incompatible slots or morph targets
    attr_roles: dict[int, set[str]] = {}
    blocked_accessors: set[int] = set()
    for mesh in gltf.get("meshes", []):
        for prim in mesh.get("primitives", []):
            attrs = prim.get("attributes") or {}
            for name, idx in attrs.items():
                if not isinstance(idx, int):
                    continue
                if name in ("NORMAL", "TANGENT", "TEXCOORD_0"):
                    attr_roles.setdefault(idx, set()).add(name)
                else:
                    blocked_accessors.add(idx)
            if isinstance(prim.get("indices"), int):
                blocked_accessors.add(prim["indices"])
            for tgt in prim.get("targets", []):
                for idx in tgt.values():
                    if isinstance(idx, int):
                        blocked_accessors.add(idx)
    for skin in gltf.get("skins", []):
        if isinstance(skin.get("inverseBindMatrices"), int):
            blocked_accessors.add(skin["inverseBindMatrices"])
    for anim in gltf.get("animations", []):
        for samp in anim.get("samplers", []):
            if isinstance(samp.get("input"), int):
                blocked_accessors.add(samp["input"])
            if isinstance(samp.get("output"), int):
                blocked_accessors.add(samp["output"])

    new_bv_chunks: dict[int, bytes] = {}
    quantized_count = 0

    for acc_idx, roles in attr_roles.items():
        if acc_idx in blocked_accessors or len(roles) != 1:
            continue
        role = next(iter(roles))
        acc = accessors[acc_idx]
        if acc.get("componentType") != 5126 or "sparse" in acc or "bufferView" not in acc:
            continue
        arr = _read_accessor_array(gltf, bin_data, acc_idx)
        if arr is None or arr.ndim != 2:
            continue
        count = arr.shape[0]
        if count == 0:
            continue

        if role == "NORMAL" and acc.get("type") == "VEC3":
            # INT16 normalized padded to 8-byte stride (6 bytes data + 2 bytes pad per vertex, 4-byte aligned)
            clamped = np.clip(arr, -1.0, 1.0)
            q = np.clip(np.rint(clamped * 32767.0), -32767.0, 32767.0).astype("<i2")
            padded = np.zeros((count, 4), dtype="<i2")
            padded[:, :3] = q
            raw_bytes = padded.tobytes()
            new_bv_idx = len(buffer_views)
            buffer_views.append(
                {
                    "buffer": 0,
                    "byteOffset": 0,
                    "byteLength": len(raw_bytes),
                    "byteStride": 8,
                    "target": 34962,
                }
            )
            new_bv_chunks[new_bv_idx] = raw_bytes
            acc["bufferView"] = new_bv_idx
            acc["byteOffset"] = 0
            acc["componentType"] = 5122
            acc["normalized"] = True
            acc.pop("min", None)
            acc.pop("max", None)
            quantized_count += 1

        elif role == "TANGENT" and acc.get("type") == "VEC4":
            # INT16 normalized (8 bytes/vertex, naturally 4-byte aligned)
            clamped = np.clip(arr, -1.0, 1.0)
            q = np.clip(np.rint(clamped * 32767.0), -32767.0, 32767.0).astype("<i2")
            raw_bytes = q.tobytes()
            new_bv_idx = len(buffer_views)
            buffer_views.append(
                {
                    "buffer": 0,
                    "byteOffset": 0,
                    "byteLength": len(raw_bytes),
                    "byteStride": 8,
                    "target": 34962,
                }
            )
            new_bv_chunks[new_bv_idx] = raw_bytes
            acc["bufferView"] = new_bv_idx
            acc["byteOffset"] = 0
            acc["componentType"] = 5122
            acc["normalized"] = True
            acc.pop("min", None)
            acc.pop("max", None)
            quantized_count += 1

        elif role == "TEXCOORD_0" and acc.get("type") == "VEC2":
            # UINT16 normalized (4 bytes/vertex) — only when all UVs fit cleanly inside [0, 1]
            min_uv = float(np.min(arr))
            max_uv = float(np.max(arr))
            if min_uv < -1e-4 or max_uv > 1.0 + 1e-4:
                continue
            clamped = np.clip(arr, 0.0, 1.0)
            q = np.clip(np.rint(clamped * 65535.0), 0.0, 65535.0).astype("<u2")
            raw_bytes = q.tobytes()
            new_bv_idx = len(buffer_views)
            buffer_views.append(
                {
                    "buffer": 0,
                    "byteOffset": 0,
                    "byteLength": len(raw_bytes),
                    "byteStride": 4,
                    "target": 34962,
                }
            )
            new_bv_chunks[new_bv_idx] = raw_bytes
            acc["bufferView"] = new_bv_idx
            acc["byteOffset"] = 0
            acc["componentType"] = 5123
            acc["normalized"] = True
            acc.pop("min", None)
            acc.pop("max", None)
            quantized_count += 1

    return new_bv_chunks, quantized_count


def _enable_watertight_backface_culling(gltf: dict[str, Any], bin_data: bytes) -> int:
    """Set `doubleSided = False` on opaque materials used strictly by closed, outward-wound primitives.

    Verifies welded topological closure (0 boundary edges at 0.1 mm weld) and positive signed
    volume (outward CCW winding) so single-sheet wing membranes and curved eyelid shells remain
    untouched (`doubleSided: True`). Returns the count of materials converted to backface-culled.
    """
    materials = gltf.get("materials", [])
    if not materials:
        return 0

    mat_has_open_or_inverted: set[int] = set()
    mat_seen: set[int] = set()

    for mesh in gltf.get("meshes", []):
        for prim in mesh.get("primitives", []):
            mat_idx = prim.get("material")
            if not isinstance(mat_idx, int) or not (0 <= mat_idx < len(materials)):
                continue
            mat_seen.add(mat_idx)
            if mat_idx in mat_has_open_or_inverted:
                continue
            mat = materials[mat_idx]
            if not mat.get("doubleSided", False) or mat.get("alphaMode", "OPAQUE") != "OPAQUE":
                mat_has_open_or_inverted.add(mat_idx)
                continue
            if prim.get("mode", 4) != 4:
                mat_has_open_or_inverted.add(mat_idx)
                continue
            pos_idx = (prim.get("attributes") or {}).get("POSITION")
            idx_acc_idx = prim.get("indices")
            if not isinstance(pos_idx, int) or not isinstance(idx_acc_idx, int):
                mat_has_open_or_inverted.add(mat_idx)
                continue
            pos = _read_accessor_array(gltf, bin_data, pos_idx)
            indices = _read_accessor_array(gltf, bin_data, idx_acc_idx)
            if pos is None or indices is None or pos.ndim != 2 or indices.size < 3 or indices.size % 3 != 0:
                mat_has_open_or_inverted.add(mat_idx)
                continue
            tris = indices.reshape(-1, 3)
            # Weld vertices at 0.1 mm resolution to verify closed, consistently-oriented shells
            qpos = np.round(pos.astype(np.float64) * 10000.0).astype(np.int64)
            vmap: dict[tuple[int, int, int], int] = {}
            lookup = np.empty(len(qpos), dtype=np.int32)
            for vi, pt in enumerate(qpos):
                k = (int(pt[0]), int(pt[1]), int(pt[2]))
                wid = vmap.get(k)
                if wid is None:
                    wid = len(vmap)
                    vmap[k] = wid
                lookup[vi] = wid
            wtris = lookup[tris]
            dir_edges: dict[tuple[int, int], int] = {}
            for a, b, c in wtris:
                ia, ib, ic = int(a), int(b), int(c)
                if ia == ib or ib == ic or ic == ia:
                    continue
                for u, v in ((ia, ib), (ib, ic), (ic, ia)):
                    dir_edges[(u, v)] = dir_edges.get((u, v), 0) + 1
            if not dir_edges or any(dir_edges.get((v, u), 0) != cnt for (u, v), cnt in dir_edges.items()):
                mat_has_open_or_inverted.add(mat_idx)
                continue
            v0 = pos[tris[:, 0]].astype(np.float64)
            v1 = pos[tris[:, 1]].astype(np.float64)
            v2 = pos[tris[:, 2]].astype(np.float64)
            signed_vol = float(np.sum(np.einsum("ij,ij->i", v0, np.cross(v1, v2))) / 6.0)
            if signed_vol <= 1e-9:
                mat_has_open_or_inverted.add(mat_idx)

    culled_count = 0
    for mat_idx in mat_seen:
        if mat_idx in mat_has_open_or_inverted:
            continue
        mat = materials[mat_idx]
        if mat.get("doubleSided", False):
            mat["doubleSided"] = False
            culled_count += 1
    return culled_count


def strip_ktx2_fallback_images(
    glb_path: str,
    *,
    generate_mipmaps: bool = True,
    optimize_animations: bool = True,
    quantize_attributes: bool = True,
    cull_watertight_backfaces: bool = True,
    strip_sheen: bool = False,
) -> tuple[int, int]:
    """Post-process a KTX2-enabled .glb in place:
    - Strip redundant PNG/WebP fallback images
    - Generate full KTX2 mipmap chains (`levelCount > 1`) + trilinear sampler filtering
    - Strip globally-constant rest-pose animation channels & deduplicate animation accessors
    - Apply `KHR_mesh_quantization` to base `NORMAL`/`TANGENT` (`INT16` norm) and `TEXCOORD_0` (`UINT16` norm)
    - Optionally strip `KHR_materials_sheen` (e.g. on static living-room surfaces)

    Returns (before_bytes, after_bytes).
    """
    with open(glb_path, "rb") as f:
        raw = f.read()

    before_size = len(raw)
    magic, version, total_len = struct.unpack_from("<III", raw, 0)
    if magic != GLB_MAGIC or version != 2:
        raise ValueError(f"Invalid GLB header in {glb_path}: magic={hex(magic)} version={version}")
    if total_len > len(raw):
        raise ValueError(f"Truncated GLB {glb_path}: header={total_len}, actual={len(raw)}")

    json_len, json_type = struct.unpack_from("<II", raw, 12)
    if json_type != CHUNK_JSON:
        raise ValueError(f"Expected JSON chunk first in {glb_path}")
    gltf = json.loads(raw[20 : 20 + json_len].decode("utf-8"))

    bin_offset = 20 + json_len
    bin_data = b""
    if bin_offset + 8 <= total_len:
        bin_len, bin_type = struct.unpack_from("<II", raw, bin_offset)
        if bin_type != CHUNK_BIN:
            raise ValueError(f"Unexpected second chunk type {hex(bin_type)} in {glb_path}")
        bin_data = raw[bin_offset + 8 : bin_offset + 8 + bin_len]

    textures = gltf.get("textures", [])
    images = gltf.get("images", [])
    buffer_views = gltf.get("bufferViews", [])

    # 1. Remove fallback texture.source whenever KHR_texture_basisu provides a KTX2 image
    ktx_texture_count = 0
    for tex in textures:
        exts = tex.get("extensions")
        if isinstance(exts, dict) and "KHR_texture_basisu" in exts:
            ktx_src = exts["KHR_texture_basisu"].get("source")
            if isinstance(ktx_src, int):
                ktx_texture_count += 1
                tex.pop("source", None)
                exts.pop("EXT_texture_webp", None)

    if ktx_texture_count == 0:
        return before_size, before_size

    # 1b. Optional sheen stripping (removes MeshPhysicalMaterial overhead on static room surfaces)
    sheen_stripped = 0
    if strip_sheen:
        for mat in gltf.get("materials", []):
            exts = mat.get("extensions")
            if isinstance(exts, dict) and "KHR_materials_sheen" in exts:
                exts.pop("KHR_materials_sheen", None)
                sheen_stripped += 1
                if not exts:
                    mat.pop("extensions", None)

    # 2. Keep only images still referenced by any texture
    used_image_indices: set[int] = set()
    for tex in textures:
        if isinstance(tex.get("source"), int):
            used_image_indices.add(tex["source"])
        exts = tex.get("extensions") or {}
        for ext_name in ("KHR_texture_basisu", "EXT_texture_webp"):
            ext = exts.get(ext_name)
            if isinstance(ext, dict) and isinstance(ext.get("source"), int):
                used_image_indices.add(ext["source"])

    img_remap: dict[int, int] = {}
    new_images = []
    for old_idx, img in enumerate(images):
        if old_idx in used_image_indices:
            img_remap[old_idx] = len(new_images)
            new_images.append(img)

    for tex in textures:
        if isinstance(tex.get("source"), int):
            tex["source"] = img_remap[tex["source"]]
        exts = tex.get("extensions") or {}
        for ext_name in ("KHR_texture_basisu", "EXT_texture_webp"):
            ext = exts.get(ext_name)
            if isinstance(ext, dict) and isinstance(ext.get("source"), int):
                ext["source"] = img_remap[ext["source"]]

    gltf["images"] = new_images

    # 2b. Generate full mipmap chains for any single-level KTX2 images
    replaced_bv_bytes: dict[int, bytes] = {}
    mipmapped_count = 0
    if generate_mipmaps and _load_libktx() is not None:
        roles = _infer_image_roles(gltf)
        for img_idx, img in enumerate(new_images):
            if img.get("mimeType") != "image/ktx2":
                continue
            bv_idx = img.get("bufferView")
            if not isinstance(bv_idx, int):
                continue
            bv = buffer_views[bv_idx]
            off = bv.get("byteOffset", 0)
            ktx_raw = bin_data[off : off + bv["byteLength"]]
            decoded = _decode_ktx2_level0_rgba(ktx_raw)
            if decoded is None:
                continue
            rgba0, _w, _h, orig_sc = decoded
            role = roles.get(img_idx, "data" if orig_sc == 2 else "color")
            use_uastc = orig_sc == 2 or role in ("normal", "data")
            mip_ktx = _encode_mipmapped_ktx2(rgba0, role, use_uastc)
            replaced_bv_bytes[bv_idx] = mip_ktx
            mipmapped_count += 1

        # Ensure mipmapped KTX2 textures use trilinear filtering (preserve NEAREST samplers on non-mipmapped/LUT textures)
        if mipmapped_count > 0:
            samplers = gltf.get("samplers")
            if not samplers:
                samplers = [{"magFilter": GLTF_LINEAR, "minFilter": GLTF_LINEAR_MIPMAP_LINEAR}]
                gltf["samplers"] = samplers
            mipmapped_imgs = {
                img_idx
                for img_idx, img in enumerate(new_images)
                if isinstance(img.get("bufferView"), int) and img["bufferView"] in replaced_bv_bytes
            }
            for tex in textures:
                basisu = (tex.get("extensions") or {}).get("KHR_texture_basisu")
                src_idx = basisu.get("source") if isinstance(basisu, dict) else tex.get("source")
                if src_idx not in mipmapped_imgs:
                    continue
                samp_idx = tex.get("sampler")
                if not isinstance(samp_idx, int) or not (0 <= samp_idx < len(samplers)):
                    tex["sampler"] = 0
                    samp_idx = 0
                samp = samplers[samp_idx]
                if samp.get("minFilter") not in (9728, 9984, 9986):
                    samp["minFilter"] = GLTF_LINEAR_MIPMAP_LINEAR
                samp.setdefault("magFilter", GLTF_LINEAR)

    # 2c. Strip globally-constant rest-pose animation channels & deduplicate animation accessors
    stripped_ch = 0
    kept_ch = 0
    deduped_acc = 0
    if optimize_animations and gltf.get("animations"):
        stripped_ch, kept_ch, deduped_acc = _optimize_animations(gltf, bin_data)
        _compact_unused_accessors(gltf)

    # 2d. Apply KHR_mesh_quantization to NORMAL/TANGENT/TEXCOORD_0 (cuts vertex VRAM ~33-40%!)
    quantized_acc = 0
    if quantize_attributes:
        quant_bv_chunks, quantized_acc = _quantize_vertex_attributes(gltf, bin_data)
        replaced_bv_bytes.update(quant_bv_chunks)

    # 2e. Enable hardware backface culling on verified watertight opaque materials
    culled_mats = 0
    if cull_watertight_backfaces:
        culled_mats = _enable_watertight_backface_culling(gltf, bin_data)

    accessors = gltf.get("accessors", [])

    # 3. Keep only bufferViews still referenced by kept images or accessors
    used_bv_indices: set[int] = set()
    for img in new_images:
        if isinstance(img.get("bufferView"), int):
            used_bv_indices.add(img["bufferView"])
    for acc in accessors:
        if isinstance(acc.get("bufferView"), int):
            used_bv_indices.add(acc["bufferView"])
        sparse = acc.get("sparse")
        if isinstance(sparse, dict):
            for key in ("indices", "values"):
                sub = sparse.get(key)
                if isinstance(sub, dict) and isinstance(sub.get("bufferView"), int):
                    used_bv_indices.add(sub["bufferView"])

    bv_remap: dict[int, int] = {}
    new_buffer_views = []
    new_bin_parts: list[bytes] = []
    cursor = 0

    for old_idx, bv in enumerate(buffer_views):
        if old_idx not in used_bv_indices:
            continue
        if old_idx in replaced_bv_bytes:
            chunk = replaced_bv_bytes[old_idx]
        else:
            old_offset = bv.get("byteOffset", 0)
            byte_len = bv["byteLength"]
            chunk = bin_data[old_offset : old_offset + byte_len]

        # Enforce strict 4-byte alignment per glTF 2.0 specification
        pad = (4 - (cursor % 4)) % 4
        if pad:
            new_bin_parts.append(b"\x00" * pad)
            cursor += pad

        new_bv = dict(bv)
        new_bv["byteOffset"] = cursor
        new_bv["byteLength"] = len(chunk)
        bv_remap[old_idx] = len(new_buffer_views)
        new_buffer_views.append(new_bv)
        new_bin_parts.append(chunk)
        cursor += len(chunk)

    for img in new_images:
        if isinstance(img.get("bufferView"), int):
            img["bufferView"] = bv_remap[img["bufferView"]]
    for acc in accessors:
        if isinstance(acc.get("bufferView"), int):
            acc["bufferView"] = bv_remap[acc["bufferView"]]
        sparse = acc.get("sparse")
        if isinstance(sparse, dict):
            for key in ("indices", "values"):
                sub = sparse.get(key)
                if isinstance(sub, dict) and isinstance(sub.get("bufferView"), int):
                    sub["bufferView"] = bv_remap[sub["bufferView"]]

    gltf["bufferViews"] = new_buffer_views

    # Final 4-byte zero-padding for BIN chunk
    bin_pad = (4 - (cursor % 4)) % 4
    if bin_pad:
        new_bin_parts.append(b"\x00" * bin_pad)
        cursor += bin_pad
    new_bin = b"".join(new_bin_parts)

    if gltf.get("buffers"):
        gltf["buffers"][0]["byteLength"] = len(new_bin)

    # 4. Update extensionsUsed / extensionsRequired accurately
    has_webp = any(img.get("mimeType") == "image/webp" for img in new_images)
    has_sheen = any(
        isinstance((mat.get("extensions") or {}).get("KHR_materials_sheen"), dict)
        for mat in gltf.get("materials", [])
    )
    has_quantized_nt = False
    for mesh in gltf.get("meshes", []):
        for prim in mesh.get("primitives", []):
            attrs = prim.get("attributes") or {}
            for slot in ("NORMAL", "TANGENT"):
                idx = attrs.get(slot)
                if isinstance(idx, int) and accessors[idx].get("componentType") != 5126:
                    has_quantized_nt = True
                    break
            if has_quantized_nt:
                break
        if has_quantized_nt:
            break

    ext_used = list(gltf.get("extensionsUsed", []))
    ext_req = list(gltf.get("extensionsRequired", []))
    if "KHR_texture_basisu" not in ext_used:
        ext_used.append("KHR_texture_basisu")
    if "KHR_texture_basisu" not in ext_req:
        ext_req.append("KHR_texture_basisu")
    if has_quantized_nt:
        if "KHR_mesh_quantization" not in ext_used:
            ext_used.append("KHR_mesh_quantization")
        if "KHR_mesh_quantization" not in ext_req:
            ext_req.append("KHR_mesh_quantization")
    if not has_webp:
        ext_used = [e for e in ext_used if e != "EXT_texture_webp"]
        ext_req = [e for e in ext_req if e != "EXT_texture_webp"]
    if not has_sheen:
        ext_used = [e for e in ext_used if e != "KHR_materials_sheen"]
        ext_req = [e for e in ext_req if e != "KHR_materials_sheen"]
    gltf["extensionsUsed"] = ext_used
    gltf["extensionsRequired"] = ext_req

    # 5. Reassemble 4-byte-aligned GLB
    json_bytes = json.dumps(gltf, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    json_pad = (4 - (len(json_bytes) % 4)) % 4
    if json_pad:
        json_bytes += b" " * json_pad

    out_total = 12 + 8 + len(json_bytes) + 8 + len(new_bin)
    header = struct.pack("<III", GLB_MAGIC, 2, out_total)
    json_hdr = struct.pack("<II", len(json_bytes), CHUNK_JSON)
    bin_hdr = struct.pack("<II", len(new_bin), CHUNK_BIN)

    tmp_path = f"{glb_path}.ktx2tmp"
    with open(tmp_path, "wb") as f:
        f.write(header)
        f.write(json_hdr)
        f.write(json_bytes)
        f.write(bin_hdr)
        f.write(new_bin)
    os.replace(tmp_path, glb_path)

    after_size = os.path.getsize(glb_path)
    extras = []
    if mipmapped_count:
        extras.append(f"{mipmapped_count} mipmapped KTX2")
    if stripped_ch:
        extras.append(f"-{stripped_ch} const anim ch ({kept_ch} kept, -{deduped_acc} dup acc)")
    if quantized_acc:
        extras.append(f"{quantized_acc} quant attrs")
    if culled_mats:
        extras.append(f"{culled_mats} backface-culled mats")
    if sheen_stripped:
        extras.append(f"-{sheen_stripped} sheen mats")
    extra_str = f" [{', '.join(extras)}]" if extras else ""
    print(
        f"Optimized GLB ({ktx_texture_count} KTX2 textures){extra_str}: "
        f"{before_size / 1048576:.2f} MiB -> {after_size / 1048576:.2f} MiB"
    )
    return before_size, after_size


if __name__ == "__main__":
    args = sys.argv[1:]
    strip_sheen_flag = "--strip-sheen" in args
    paths = [a for a in args if not a.startswith("--")]
    if not paths:
        print("Usage: python3.13 glb_ktx2_strip.py [--strip-sheen] <file1.glb> [file2.glb ...]")
        sys.exit(1)
    for p in paths:
        is_room = os.path.basename(p) == "living_room.glb"
        strip_ktx2_fallback_images(p, strip_sheen=strip_sheen_flag or is_room)
