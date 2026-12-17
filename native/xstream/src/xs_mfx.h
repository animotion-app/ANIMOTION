/*
 * xs_mfx.h - the few Intel Media SDK 1.x declarations animotion-xstream uses (decode only), laid out as Intel's own
 * headers (mfxdefs.h, mfxstructures.h, mfxsession.h, mfxvideo.h: MIT licence, Copyright (c) 2007-2019 Intel
 * Corporation). The head unit has the library (libmfxhw64, API 1.24) but no headers; it is opened at run time.
 */
#ifndef XS_MFX_H
#define XS_MFX_H
#include <stdint.h>

typedef uint8_t mfxU8; typedef uint16_t mfxU16; typedef uint32_t mfxU32; typedef int32_t mfxI32;
typedef uint64_t mfxU64; typedef void *mfxHDL; typedef mfxHDL mfxMemId; typedef int32_t mfxIMPL;
typedef int mfxStatus;

enum {
    MFX_ERR_NONE = 0, MFX_ERR_UNKNOWN = -1, MFX_ERR_UNSUPPORTED = -3, MFX_ERR_MEMORY_ALLOC = -4,
    MFX_ERR_NOT_INITIALIZED = -8, MFX_ERR_MORE_DATA = -10, MFX_ERR_MORE_SURFACE = -11, MFX_ERR_DEVICE_LOST = -13,
    MFX_ERR_INCOMPATIBLE_VIDEO_PARAM = -14, MFX_ERR_INVALID_VIDEO_PARAM = -15, MFX_ERR_DEVICE_FAILED = -17,
    MFX_ERR_GPU_HANG = -21, MFX_ERR_REALLOC_SURFACE = -22,
    MFX_WRN_IN_EXECUTION = 1, MFX_WRN_DEVICE_BUSY = 2, MFX_WRN_VIDEO_PARAM_CHANGED = 3, MFX_WRN_PARTIAL_ACCELERATION = 4
};

#define MFX_MAKEFOURCC(A, B, C, D) ((((int)A)) + (((int)B) << 8) + (((int)C) << 16) + (((int)D) << 24))
enum { MFX_IMPL_SOFTWARE = 0x0001, MFX_IMPL_HARDWARE = 0x0002, MFX_IMPL_HARDWARE_ANY = 0x0004, MFX_IMPL_VIA_VAAPI = 0x0400 };
enum { MFX_FOURCC_NV12 = MFX_MAKEFOURCC('N', 'V', '1', '2') };
enum { MFX_CODEC_AVC = MFX_MAKEFOURCC('A', 'V', 'C', ' ') };
enum { MFX_IOPATTERN_OUT_SYSTEM_MEMORY = 0x20 };
enum { MFX_HANDLE_VA_DISPLAY = 4 };

typedef union { struct { mfxU16 Minor; mfxU16 Major; }; mfxU32 Version; } mfxVersion;
typedef struct { mfxU32 BufferId; mfxU32 BufferSz; } mfxExtBuffer;

typedef struct {
    mfxU32 reserved[8];
    mfxU64 TimeStamp;
    mfxU8 *Data;
    mfxU32 DataOffset, DataLength, MaxLength;
    mfxU16 PicStruct, FrameType, DataFlag, reserved2;
} mfxBitstream;

typedef struct _mfxSyncPoint *mfxSyncPoint;
typedef struct _mfxSession *mfxSession;

typedef struct {
    mfxU32 reserved[4];
    mfxU16 reserved4, BitDepthLuma, BitDepthChroma, Shift;
    mfxU16 FrameId[4];
    mfxU32 FourCC;
    mfxU16 Width, Height, CropX, CropY, CropW, CropH;
    mfxU32 FrameRateExtN, FrameRateExtD;
    mfxU16 reserved3, AspectRatioW, AspectRatioH, PicStruct, ChromaFormat, reserved2;
} mfxFrameInfo;

typedef struct {
    mfxU32 reserved[8];
    mfxU64 TimeStamp;
    mfxU32 FrameOrder;
    mfxU16 Locked, Pitch;
    mfxU8 *Y;
    mfxU8 *UV;
    mfxU8 *V;
    mfxU8 *A;
    mfxMemId MemId;
    mfxU16 Corrupted, DataFlag;
} mfxFrameData;

typedef struct { mfxU32 reserved[4]; mfxFrameInfo Info; mfxFrameData Data; } mfxFrameSurface1;

typedef struct {
    mfxU32 reserved[7];
    mfxU16 LowPower, BRCParamMultiplier;
    mfxFrameInfo FrameInfo;
    mfxU32 CodecId;
    mfxU16 CodecProfile, CodecLevel, NumThread;
    mfxU16 DecodedOrder, ExtendedPicStruct, TimeStampCalc, SliceGroupsPresent;
    mfxU16 reserved2[9];
} mfxInfoMFX;

typedef struct { mfxU32 reserved[8]; mfxFrameInfo In, Out; } mfxInfoVPP;

typedef struct {
    mfxU32 reserved[3];
    mfxU16 reserved3, AsyncDepth;
    union { mfxInfoMFX mfx; mfxInfoVPP vpp; };
    mfxU16 Protected, IOPattern;
    mfxExtBuffer **ExtParam;
    mfxU16 NumExtParam, reserved2;
} mfxVideoParam;

typedef struct {
    mfxU32 reserved[4];
    mfxFrameInfo Info;
    mfxU16 Type, NumFrameMin, NumFrameSuggested, reserved2;
} mfxFrameAllocRequest;

/* MFXInitEx's parameters (API 1.14): GPUCopy on makes the library copy decoded frames to system memory on the GPU */
typedef struct {
    mfxIMPL Implementation;
    mfxVersion Version;
    mfxU16 ExternalThreads;
    union { struct { mfxExtBuffer **ExtParam; mfxU16 NumExtParam; }; mfxU16 reserved2[5]; };
    mfxU16 GPUCopy;
    mfxU16 reserved[21];
} mfxInitParam;
enum { MFX_GPUCOPY_DEFAULT = 0, MFX_GPUCOPY_ON = 1, MFX_GPUCOPY_OFF = 2 };

/* 0.2.11: the video processor (VPP), for its detail enhancement (the chip's own sharpening; mfxvideo.h, mfxstructures.h) */
enum { MFX_IOPATTERN_IN_SYSTEM_MEMORY = 0x02 };
enum { MFX_PICSTRUCT_PROGRESSIVE = 0x01, MFX_CHROMAFORMAT_YUV420 = 1 };
enum { MFX_EXTBUFF_VPP_DETAIL = MFX_MAKEFOURCC('D', 'E', 'T', ' ') };
typedef struct { mfxExtBuffer Header; mfxU16 DetailFactor; mfxU16 reserved[11]; } mfxExtVPPDetail;

#endif
