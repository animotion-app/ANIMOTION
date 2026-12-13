/* nes_core.js: jsnes (https://github.com/bfirsh/jsnes, 76366868000770add5354dc419c9b9bdab19c30f), bundled for Node 8 by tools/bake_retro_cores.js.
 * Copyright the jsnes authors (AUTHORS.md upstream). Licensed under the Apache License, Version 2.0; the licence text is in NOTICE.
 * Unmodified apart from the bundling. */
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getOwnPropSymbols = Object.getOwnPropertySymbols;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __propIsEnum = Object.prototype.propertyIsEnumerable;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __spreadValues = (a, b) => {
  for (var prop in b || (b = {}))
    if (__hasOwnProp.call(b, prop))
      __defNormalProp(a, prop, b[prop]);
  if (__getOwnPropSymbols)
    for (var prop of __getOwnPropSymbols(b)) {
      if (__propIsEnum.call(b, prop))
        __defNormalProp(a, prop, b[prop]);
    }
  return a;
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

// ../../../tmp/cores/jsnes/src/index.js
var index_exports = {};
__export(index_exports, {
  Browser: () => Browser,
  Controller: () => controller_default,
  GameGenie: () => gamegenie_default,
  NES: () => nes_default
});
module.exports = __toCommonJS(index_exports);

// ../../../tmp/cores/jsnes/src/utils.js
function copyArrayElements(src, srcPos, dest, destPos, length) {
  for (let i = 0; i < length; ++i) {
    dest[destPos + i] = src[srcPos + i];
  }
}
function fromJSON(obj, state) {
  const props = obj.constructor.JSON_PROPERTIES;
  for (let i = 0; i < props.length; i++) {
    const prop = props[i];
    const current = obj[prop];
    const value = state[prop];
    if (ArrayBuffer.isView(current) && Array.isArray(value)) {
      current.set(value);
    } else {
      obj[prop] = value;
    }
  }
}
function toJSON(obj) {
  const state = {};
  const props = obj.constructor.JSON_PROPERTIES;
  for (let i = 0; i < props.length; i++) {
    const prop = props[i];
    const value = obj[prop];
    state[prop] = ArrayBuffer.isView(value) ? Array.from(value) : value;
  }
  return state;
}

// ../../../tmp/cores/jsnes/src/cpu.js
var ADDR_ZP = 0;
var ADDR_REL = 1;
var ADDR_IMP = 2;
var ADDR_ABS = 3;
var ADDR_ACC = 4;
var ADDR_IMM = 5;
var ADDR_ZPX = 6;
var ADDR_ZPY = 7;
var ADDR_ABSX = 8;
var ADDR_ABSY = 9;
var ADDR_PREIDXIND = 10;
var ADDR_POSTIDXIND = 11;
var ADDR_INDABS = 12;
var INS_ADC = 0;
var INS_AND = 1;
var INS_ASL = 2;
var INS_BCC = 3;
var INS_BCS = 4;
var INS_BEQ = 5;
var INS_BIT = 6;
var INS_BMI = 7;
var INS_BNE = 8;
var INS_BPL = 9;
var INS_BRK = 10;
var INS_BVC = 11;
var INS_BVS = 12;
var INS_CLC = 13;
var INS_CLD = 14;
var INS_CLI = 15;
var INS_CLV = 16;
var INS_CMP = 17;
var INS_CPX = 18;
var INS_CPY = 19;
var INS_DEC = 20;
var INS_DEX = 21;
var INS_DEY = 22;
var INS_EOR = 23;
var INS_INC = 24;
var INS_INX = 25;
var INS_INY = 26;
var INS_JMP = 27;
var INS_JSR = 28;
var INS_LDA = 29;
var INS_LDX = 30;
var INS_LDY = 31;
var INS_LSR = 32;
var INS_NOP = 33;
var INS_ORA = 34;
var INS_PHA = 35;
var INS_PHP = 36;
var INS_PLA = 37;
var INS_PLP = 38;
var INS_ROL = 39;
var INS_ROR = 40;
var INS_RTI = 41;
var INS_RTS = 42;
var INS_SBC = 43;
var INS_SEC = 44;
var INS_SED = 45;
var INS_SEI = 46;
var INS_STA = 47;
var INS_STX = 48;
var INS_STY = 49;
var INS_TAX = 50;
var INS_TAY = 51;
var INS_TSX = 52;
var INS_TXA = 53;
var INS_TXS = 54;
var INS_TYA = 55;
var INS_ALR = 56;
var INS_ANC = 57;
var INS_ARR = 58;
var INS_AXS = 59;
var INS_LAX = 60;
var INS_SAX = 61;
var INS_DCP = 62;
var INS_ISC = 63;
var INS_RLA = 64;
var INS_RRA = 65;
var INS_SLO = 66;
var INS_SRE = 67;
var INS_SKB = 68;
var INS_IGN = 69;
var INS_SHA = 71;
var INS_SHS = 72;
var INS_SHY = 73;
var INS_SHX = 74;
var INS_LAE = 75;
var INS_ANE = 76;
var INS_LXA = 77;
var OPCODE_TABLE = {
  // ADC — Add with carry
  105: { ins: INS_ADC, mode: ADDR_IMM, size: 2, cycles: 2 },
  101: { ins: INS_ADC, mode: ADDR_ZP, size: 2, cycles: 3 },
  117: { ins: INS_ADC, mode: ADDR_ZPX, size: 2, cycles: 4 },
  109: { ins: INS_ADC, mode: ADDR_ABS, size: 3, cycles: 4 },
  125: { ins: INS_ADC, mode: ADDR_ABSX, size: 3, cycles: 4 },
  121: { ins: INS_ADC, mode: ADDR_ABSY, size: 3, cycles: 4 },
  97: { ins: INS_ADC, mode: ADDR_PREIDXIND, size: 2, cycles: 6 },
  113: { ins: INS_ADC, mode: ADDR_POSTIDXIND, size: 2, cycles: 5 },
  // AND — Bitwise AND with accumulator
  41: { ins: INS_AND, mode: ADDR_IMM, size: 2, cycles: 2 },
  37: { ins: INS_AND, mode: ADDR_ZP, size: 2, cycles: 3 },
  53: { ins: INS_AND, mode: ADDR_ZPX, size: 2, cycles: 4 },
  45: { ins: INS_AND, mode: ADDR_ABS, size: 3, cycles: 4 },
  61: { ins: INS_AND, mode: ADDR_ABSX, size: 3, cycles: 4 },
  57: { ins: INS_AND, mode: ADDR_ABSY, size: 3, cycles: 4 },
  33: { ins: INS_AND, mode: ADDR_PREIDXIND, size: 2, cycles: 6 },
  49: { ins: INS_AND, mode: ADDR_POSTIDXIND, size: 2, cycles: 5 },
  // ASL — Arithmetic shift left
  10: { ins: INS_ASL, mode: ADDR_ACC, size: 1, cycles: 2 },
  6: { ins: INS_ASL, mode: ADDR_ZP, size: 2, cycles: 5 },
  22: { ins: INS_ASL, mode: ADDR_ZPX, size: 2, cycles: 6 },
  14: { ins: INS_ASL, mode: ADDR_ABS, size: 3, cycles: 6 },
  30: { ins: INS_ASL, mode: ADDR_ABSX, size: 3, cycles: 7 },
  // Branches — each tests a status flag and jumps relative to PC if it matches
  144: { ins: INS_BCC, mode: ADDR_REL, size: 2, cycles: 2 },
  176: { ins: INS_BCS, mode: ADDR_REL, size: 2, cycles: 2 },
  240: { ins: INS_BEQ, mode: ADDR_REL, size: 2, cycles: 2 },
  48: { ins: INS_BMI, mode: ADDR_REL, size: 2, cycles: 2 },
  208: { ins: INS_BNE, mode: ADDR_REL, size: 2, cycles: 2 },
  16: { ins: INS_BPL, mode: ADDR_REL, size: 2, cycles: 2 },
  80: { ins: INS_BVC, mode: ADDR_REL, size: 2, cycles: 2 },
  112: { ins: INS_BVS, mode: ADDR_REL, size: 2, cycles: 2 },
  // BIT — Test bits in memory against accumulator
  36: { ins: INS_BIT, mode: ADDR_ZP, size: 2, cycles: 3 },
  44: { ins: INS_BIT, mode: ADDR_ABS, size: 3, cycles: 4 },
  // BRK — Software interrupt
  0: { ins: INS_BRK, mode: ADDR_IMP, size: 1, cycles: 7 },
  // Flag clears
  24: { ins: INS_CLC, mode: ADDR_IMP, size: 1, cycles: 2 },
  216: { ins: INS_CLD, mode: ADDR_IMP, size: 1, cycles: 2 },
  88: { ins: INS_CLI, mode: ADDR_IMP, size: 1, cycles: 2 },
  184: { ins: INS_CLV, mode: ADDR_IMP, size: 1, cycles: 2 },
  // CMP — Compare memory with accumulator (sets flags only)
  201: { ins: INS_CMP, mode: ADDR_IMM, size: 2, cycles: 2 },
  197: { ins: INS_CMP, mode: ADDR_ZP, size: 2, cycles: 3 },
  213: { ins: INS_CMP, mode: ADDR_ZPX, size: 2, cycles: 4 },
  205: { ins: INS_CMP, mode: ADDR_ABS, size: 3, cycles: 4 },
  221: { ins: INS_CMP, mode: ADDR_ABSX, size: 3, cycles: 4 },
  217: { ins: INS_CMP, mode: ADDR_ABSY, size: 3, cycles: 4 },
  193: { ins: INS_CMP, mode: ADDR_PREIDXIND, size: 2, cycles: 6 },
  209: { ins: INS_CMP, mode: ADDR_POSTIDXIND, size: 2, cycles: 5 },
  // CPX — Compare memory with X
  224: { ins: INS_CPX, mode: ADDR_IMM, size: 2, cycles: 2 },
  228: { ins: INS_CPX, mode: ADDR_ZP, size: 2, cycles: 3 },
  236: { ins: INS_CPX, mode: ADDR_ABS, size: 3, cycles: 4 },
  // CPY — Compare memory with Y
  192: { ins: INS_CPY, mode: ADDR_IMM, size: 2, cycles: 2 },
  196: { ins: INS_CPY, mode: ADDR_ZP, size: 2, cycles: 3 },
  204: { ins: INS_CPY, mode: ADDR_ABS, size: 3, cycles: 4 },
  // DEC — Decrement memory by one
  198: { ins: INS_DEC, mode: ADDR_ZP, size: 2, cycles: 5 },
  214: { ins: INS_DEC, mode: ADDR_ZPX, size: 2, cycles: 6 },
  206: { ins: INS_DEC, mode: ADDR_ABS, size: 3, cycles: 6 },
  222: { ins: INS_DEC, mode: ADDR_ABSX, size: 3, cycles: 7 },
  // DEX / DEY — Decrement X / Y by one
  202: { ins: INS_DEX, mode: ADDR_IMP, size: 1, cycles: 2 },
  136: { ins: INS_DEY, mode: ADDR_IMP, size: 1, cycles: 2 },
  // EOR — Bitwise exclusive-OR with accumulator
  73: { ins: INS_EOR, mode: ADDR_IMM, size: 2, cycles: 2 },
  69: { ins: INS_EOR, mode: ADDR_ZP, size: 2, cycles: 3 },
  85: { ins: INS_EOR, mode: ADDR_ZPX, size: 2, cycles: 4 },
  77: { ins: INS_EOR, mode: ADDR_ABS, size: 3, cycles: 4 },
  93: { ins: INS_EOR, mode: ADDR_ABSX, size: 3, cycles: 4 },
  89: { ins: INS_EOR, mode: ADDR_ABSY, size: 3, cycles: 4 },
  65: { ins: INS_EOR, mode: ADDR_PREIDXIND, size: 2, cycles: 6 },
  81: { ins: INS_EOR, mode: ADDR_POSTIDXIND, size: 2, cycles: 5 },
  // INC — Increment memory by one
  230: { ins: INS_INC, mode: ADDR_ZP, size: 2, cycles: 5 },
  246: { ins: INS_INC, mode: ADDR_ZPX, size: 2, cycles: 6 },
  238: { ins: INS_INC, mode: ADDR_ABS, size: 3, cycles: 6 },
  254: { ins: INS_INC, mode: ADDR_ABSX, size: 3, cycles: 7 },
  // INX / INY — Increment X / Y by one
  232: { ins: INS_INX, mode: ADDR_IMP, size: 1, cycles: 2 },
  200: { ins: INS_INY, mode: ADDR_IMP, size: 1, cycles: 2 },
  // JMP — Unconditional jump (absolute or via indirect pointer)
  76: { ins: INS_JMP, mode: ADDR_ABS, size: 3, cycles: 3 },
  108: { ins: INS_JMP, mode: ADDR_INDABS, size: 3, cycles: 5 },
  // JSR — Jump to subroutine (pushes return address first)
  32: { ins: INS_JSR, mode: ADDR_ABS, size: 3, cycles: 6 },
  // LDA — Load accumulator from memory
  169: { ins: INS_LDA, mode: ADDR_IMM, size: 2, cycles: 2 },
  165: { ins: INS_LDA, mode: ADDR_ZP, size: 2, cycles: 3 },
  181: { ins: INS_LDA, mode: ADDR_ZPX, size: 2, cycles: 4 },
  173: { ins: INS_LDA, mode: ADDR_ABS, size: 3, cycles: 4 },
  189: { ins: INS_LDA, mode: ADDR_ABSX, size: 3, cycles: 4 },
  185: { ins: INS_LDA, mode: ADDR_ABSY, size: 3, cycles: 4 },
  161: { ins: INS_LDA, mode: ADDR_PREIDXIND, size: 2, cycles: 6 },
  177: { ins: INS_LDA, mode: ADDR_POSTIDXIND, size: 2, cycles: 5 },
  // LDX — Load X from memory
  162: { ins: INS_LDX, mode: ADDR_IMM, size: 2, cycles: 2 },
  166: { ins: INS_LDX, mode: ADDR_ZP, size: 2, cycles: 3 },
  182: { ins: INS_LDX, mode: ADDR_ZPY, size: 2, cycles: 4 },
  174: { ins: INS_LDX, mode: ADDR_ABS, size: 3, cycles: 4 },
  190: { ins: INS_LDX, mode: ADDR_ABSY, size: 3, cycles: 4 },
  // LDY — Load Y from memory
  160: { ins: INS_LDY, mode: ADDR_IMM, size: 2, cycles: 2 },
  164: { ins: INS_LDY, mode: ADDR_ZP, size: 2, cycles: 3 },
  180: { ins: INS_LDY, mode: ADDR_ZPX, size: 2, cycles: 4 },
  172: { ins: INS_LDY, mode: ADDR_ABS, size: 3, cycles: 4 },
  188: { ins: INS_LDY, mode: ADDR_ABSX, size: 3, cycles: 4 },
  // LSR — Logical shift right
  74: { ins: INS_LSR, mode: ADDR_ACC, size: 1, cycles: 2 },
  70: { ins: INS_LSR, mode: ADDR_ZP, size: 2, cycles: 5 },
  86: { ins: INS_LSR, mode: ADDR_ZPX, size: 2, cycles: 6 },
  78: { ins: INS_LSR, mode: ADDR_ABS, size: 3, cycles: 6 },
  94: { ins: INS_LSR, mode: ADDR_ABSX, size: 3, cycles: 7 },
  // NOP — No operation. $EA is the official NOP; the other six bytes are
  // unofficial single-byte NOPs that the 6502's decoder happens to treat
  // identically, and we handle them the same way.
  26: { ins: INS_NOP, mode: ADDR_IMP, size: 1, cycles: 2 },
  58: { ins: INS_NOP, mode: ADDR_IMP, size: 1, cycles: 2 },
  90: { ins: INS_NOP, mode: ADDR_IMP, size: 1, cycles: 2 },
  122: { ins: INS_NOP, mode: ADDR_IMP, size: 1, cycles: 2 },
  218: { ins: INS_NOP, mode: ADDR_IMP, size: 1, cycles: 2 },
  234: { ins: INS_NOP, mode: ADDR_IMP, size: 1, cycles: 2 },
  250: { ins: INS_NOP, mode: ADDR_IMP, size: 1, cycles: 2 },
  // ORA — Bitwise OR with accumulator
  9: { ins: INS_ORA, mode: ADDR_IMM, size: 2, cycles: 2 },
  5: { ins: INS_ORA, mode: ADDR_ZP, size: 2, cycles: 3 },
  21: { ins: INS_ORA, mode: ADDR_ZPX, size: 2, cycles: 4 },
  13: { ins: INS_ORA, mode: ADDR_ABS, size: 3, cycles: 4 },
  29: { ins: INS_ORA, mode: ADDR_ABSX, size: 3, cycles: 4 },
  25: { ins: INS_ORA, mode: ADDR_ABSY, size: 3, cycles: 4 },
  1: { ins: INS_ORA, mode: ADDR_PREIDXIND, size: 2, cycles: 6 },
  17: { ins: INS_ORA, mode: ADDR_POSTIDXIND, size: 2, cycles: 5 },
  // Stack pushes/pulls — PHA/PLA move the accumulator, PHP/PLP the status
  // register. The 6502 stack lives in page 1 ($0100-$01FF), with SP as an
  // offset into that page.
  72: { ins: INS_PHA, mode: ADDR_IMP, size: 1, cycles: 3 },
  8: { ins: INS_PHP, mode: ADDR_IMP, size: 1, cycles: 3 },
  104: { ins: INS_PLA, mode: ADDR_IMP, size: 1, cycles: 4 },
  40: { ins: INS_PLP, mode: ADDR_IMP, size: 1, cycles: 4 },
  // ROL — Rotate left through carry
  42: { ins: INS_ROL, mode: ADDR_ACC, size: 1, cycles: 2 },
  38: { ins: INS_ROL, mode: ADDR_ZP, size: 2, cycles: 5 },
  54: { ins: INS_ROL, mode: ADDR_ZPX, size: 2, cycles: 6 },
  46: { ins: INS_ROL, mode: ADDR_ABS, size: 3, cycles: 6 },
  62: { ins: INS_ROL, mode: ADDR_ABSX, size: 3, cycles: 7 },
  // ROR — Rotate right through carry
  106: { ins: INS_ROR, mode: ADDR_ACC, size: 1, cycles: 2 },
  102: { ins: INS_ROR, mode: ADDR_ZP, size: 2, cycles: 5 },
  118: { ins: INS_ROR, mode: ADDR_ZPX, size: 2, cycles: 6 },
  110: { ins: INS_ROR, mode: ADDR_ABS, size: 3, cycles: 6 },
  126: { ins: INS_ROR, mode: ADDR_ABSX, size: 3, cycles: 7 },
  // RTI / RTS — Return from interrupt handler / subroutine
  64: { ins: INS_RTI, mode: ADDR_IMP, size: 1, cycles: 6 },
  96: { ins: INS_RTS, mode: ADDR_IMP, size: 1, cycles: 6 },
  // SBC — Subtract memory from accumulator with borrow.
  // $EB is an unofficial alternate opcode that the 6502's decoder treats
  // identically to the official $E9 (immediate SBC).
  233: { ins: INS_SBC, mode: ADDR_IMM, size: 2, cycles: 2 },
  235: { ins: INS_SBC, mode: ADDR_IMM, size: 2, cycles: 2 },
  229: { ins: INS_SBC, mode: ADDR_ZP, size: 2, cycles: 3 },
  245: { ins: INS_SBC, mode: ADDR_ZPX, size: 2, cycles: 4 },
  237: { ins: INS_SBC, mode: ADDR_ABS, size: 3, cycles: 4 },
  253: { ins: INS_SBC, mode: ADDR_ABSX, size: 3, cycles: 4 },
  249: { ins: INS_SBC, mode: ADDR_ABSY, size: 3, cycles: 4 },
  225: { ins: INS_SBC, mode: ADDR_PREIDXIND, size: 2, cycles: 6 },
  241: { ins: INS_SBC, mode: ADDR_POSTIDXIND, size: 2, cycles: 5 },
  // Flag sets
  56: { ins: INS_SEC, mode: ADDR_IMP, size: 1, cycles: 2 },
  248: { ins: INS_SED, mode: ADDR_IMP, size: 1, cycles: 2 },
  120: { ins: INS_SEI, mode: ADDR_IMP, size: 1, cycles: 2 },
  // STA — Store accumulator to memory
  133: { ins: INS_STA, mode: ADDR_ZP, size: 2, cycles: 3 },
  149: { ins: INS_STA, mode: ADDR_ZPX, size: 2, cycles: 4 },
  141: { ins: INS_STA, mode: ADDR_ABS, size: 3, cycles: 4 },
  157: { ins: INS_STA, mode: ADDR_ABSX, size: 3, cycles: 5 },
  153: { ins: INS_STA, mode: ADDR_ABSY, size: 3, cycles: 5 },
  129: { ins: INS_STA, mode: ADDR_PREIDXIND, size: 2, cycles: 6 },
  145: { ins: INS_STA, mode: ADDR_POSTIDXIND, size: 2, cycles: 6 },
  // STX — Store X to memory
  134: { ins: INS_STX, mode: ADDR_ZP, size: 2, cycles: 3 },
  150: { ins: INS_STX, mode: ADDR_ZPY, size: 2, cycles: 4 },
  142: { ins: INS_STX, mode: ADDR_ABS, size: 3, cycles: 4 },
  // STY — Store Y to memory
  132: { ins: INS_STY, mode: ADDR_ZP, size: 2, cycles: 3 },
  148: { ins: INS_STY, mode: ADDR_ZPX, size: 2, cycles: 4 },
  140: { ins: INS_STY, mode: ADDR_ABS, size: 3, cycles: 4 },
  // Register transfers — copy one register to another in a single cycle
  170: { ins: INS_TAX, mode: ADDR_IMP, size: 1, cycles: 2 },
  168: { ins: INS_TAY, mode: ADDR_IMP, size: 1, cycles: 2 },
  186: { ins: INS_TSX, mode: ADDR_IMP, size: 1, cycles: 2 },
  138: { ins: INS_TXA, mode: ADDR_IMP, size: 1, cycles: 2 },
  154: { ins: INS_TXS, mode: ADDR_IMP, size: 1, cycles: 2 },
  152: { ins: INS_TYA, mode: ADDR_IMP, size: 1, cycles: 2 },
  // --- Unofficial opcodes ---
  //
  // These aren't part of the official 6502 spec but fall out of the chip's
  // decoder logic. Nestest and AccuracyCoin exercise them, and a handful
  // of shipped NES games rely on them. See the INS_* comments above for
  // what each one actually computes.
  // ALR (ASR) — AND then LSR
  75: { ins: INS_ALR, mode: ADDR_IMM, size: 2, cycles: 2 },
  // ANC — AND, with carry also set to bit 7 of the result
  11: { ins: INS_ANC, mode: ADDR_IMM, size: 2, cycles: 2 },
  43: { ins: INS_ANC, mode: ADDR_IMM, size: 2, cycles: 2 },
  // ARR — AND then ROR (with quirky N/V/C flag behavior)
  107: { ins: INS_ARR, mode: ADDR_IMM, size: 2, cycles: 2 },
  // AXS (SBX) — X = (A & X) - immediate
  203: { ins: INS_AXS, mode: ADDR_IMM, size: 2, cycles: 2 },
  // LAX — Load A and X simultaneously from memory
  163: { ins: INS_LAX, mode: ADDR_PREIDXIND, size: 2, cycles: 6 },
  167: { ins: INS_LAX, mode: ADDR_ZP, size: 2, cycles: 3 },
  175: { ins: INS_LAX, mode: ADDR_ABS, size: 3, cycles: 4 },
  179: { ins: INS_LAX, mode: ADDR_POSTIDXIND, size: 2, cycles: 5 },
  183: { ins: INS_LAX, mode: ADDR_ZPY, size: 2, cycles: 4 },
  191: { ins: INS_LAX, mode: ADDR_ABSY, size: 3, cycles: 4 },
  // SAX — Store (A & X) to memory
  131: { ins: INS_SAX, mode: ADDR_PREIDXIND, size: 2, cycles: 6 },
  135: { ins: INS_SAX, mode: ADDR_ZP, size: 2, cycles: 3 },
  143: { ins: INS_SAX, mode: ADDR_ABS, size: 3, cycles: 4 },
  151: { ins: INS_SAX, mode: ADDR_ZPY, size: 2, cycles: 4 },
  // DCP — DEC memory then CMP with A
  195: { ins: INS_DCP, mode: ADDR_PREIDXIND, size: 2, cycles: 8 },
  199: { ins: INS_DCP, mode: ADDR_ZP, size: 2, cycles: 5 },
  207: { ins: INS_DCP, mode: ADDR_ABS, size: 3, cycles: 6 },
  211: { ins: INS_DCP, mode: ADDR_POSTIDXIND, size: 2, cycles: 8 },
  215: { ins: INS_DCP, mode: ADDR_ZPX, size: 2, cycles: 6 },
  219: { ins: INS_DCP, mode: ADDR_ABSY, size: 3, cycles: 7 },
  223: { ins: INS_DCP, mode: ADDR_ABSX, size: 3, cycles: 7 },
  // ISC (ISB) — INC memory then SBC from A
  227: { ins: INS_ISC, mode: ADDR_PREIDXIND, size: 2, cycles: 8 },
  231: { ins: INS_ISC, mode: ADDR_ZP, size: 2, cycles: 5 },
  239: { ins: INS_ISC, mode: ADDR_ABS, size: 3, cycles: 6 },
  243: { ins: INS_ISC, mode: ADDR_POSTIDXIND, size: 2, cycles: 8 },
  247: { ins: INS_ISC, mode: ADDR_ZPX, size: 2, cycles: 6 },
  251: { ins: INS_ISC, mode: ADDR_ABSY, size: 3, cycles: 7 },
  255: { ins: INS_ISC, mode: ADDR_ABSX, size: 3, cycles: 7 },
  // RLA — ROL memory then AND with A
  35: { ins: INS_RLA, mode: ADDR_PREIDXIND, size: 2, cycles: 8 },
  39: { ins: INS_RLA, mode: ADDR_ZP, size: 2, cycles: 5 },
  47: { ins: INS_RLA, mode: ADDR_ABS, size: 3, cycles: 6 },
  51: { ins: INS_RLA, mode: ADDR_POSTIDXIND, size: 2, cycles: 8 },
  55: { ins: INS_RLA, mode: ADDR_ZPX, size: 2, cycles: 6 },
  59: { ins: INS_RLA, mode: ADDR_ABSY, size: 3, cycles: 7 },
  63: { ins: INS_RLA, mode: ADDR_ABSX, size: 3, cycles: 7 },
  // RRA — ROR memory then ADC with A
  99: { ins: INS_RRA, mode: ADDR_PREIDXIND, size: 2, cycles: 8 },
  103: { ins: INS_RRA, mode: ADDR_ZP, size: 2, cycles: 5 },
  111: { ins: INS_RRA, mode: ADDR_ABS, size: 3, cycles: 6 },
  115: { ins: INS_RRA, mode: ADDR_POSTIDXIND, size: 2, cycles: 8 },
  119: { ins: INS_RRA, mode: ADDR_ZPX, size: 2, cycles: 6 },
  123: { ins: INS_RRA, mode: ADDR_ABSY, size: 3, cycles: 7 },
  127: { ins: INS_RRA, mode: ADDR_ABSX, size: 3, cycles: 7 },
  // SLO — ASL memory then ORA with A
  3: { ins: INS_SLO, mode: ADDR_PREIDXIND, size: 2, cycles: 8 },
  7: { ins: INS_SLO, mode: ADDR_ZP, size: 2, cycles: 5 },
  15: { ins: INS_SLO, mode: ADDR_ABS, size: 3, cycles: 6 },
  19: { ins: INS_SLO, mode: ADDR_POSTIDXIND, size: 2, cycles: 8 },
  23: { ins: INS_SLO, mode: ADDR_ZPX, size: 2, cycles: 6 },
  27: { ins: INS_SLO, mode: ADDR_ABSY, size: 3, cycles: 7 },
  31: { ins: INS_SLO, mode: ADDR_ABSX, size: 3, cycles: 7 },
  // SRE — LSR memory then EOR with A
  67: { ins: INS_SRE, mode: ADDR_PREIDXIND, size: 2, cycles: 8 },
  71: { ins: INS_SRE, mode: ADDR_ZP, size: 2, cycles: 5 },
  79: { ins: INS_SRE, mode: ADDR_ABS, size: 3, cycles: 6 },
  83: { ins: INS_SRE, mode: ADDR_POSTIDXIND, size: 2, cycles: 8 },
  87: { ins: INS_SRE, mode: ADDR_ZPX, size: 2, cycles: 6 },
  91: { ins: INS_SRE, mode: ADDR_ABSY, size: 3, cycles: 7 },
  95: { ins: INS_SRE, mode: ADDR_ABSX, size: 3, cycles: 7 },
  // SKB — 2-byte NOP that skips an immediate byte
  128: { ins: INS_SKB, mode: ADDR_IMM, size: 2, cycles: 2 },
  130: { ins: INS_SKB, mode: ADDR_IMM, size: 2, cycles: 2 },
  137: { ins: INS_SKB, mode: ADDR_IMM, size: 2, cycles: 2 },
  194: { ins: INS_SKB, mode: ADDR_IMM, size: 2, cycles: 2 },
  226: { ins: INS_SKB, mode: ADDR_IMM, size: 2, cycles: 2 },
  // IGN — 3-byte NOP that still performs a memory read
  12: { ins: INS_IGN, mode: ADDR_ABS, size: 3, cycles: 4 },
  28: { ins: INS_IGN, mode: ADDR_ABSX, size: 3, cycles: 4 },
  60: { ins: INS_IGN, mode: ADDR_ABSX, size: 3, cycles: 4 },
  92: { ins: INS_IGN, mode: ADDR_ABSX, size: 3, cycles: 4 },
  124: { ins: INS_IGN, mode: ADDR_ABSX, size: 3, cycles: 4 },
  220: { ins: INS_IGN, mode: ADDR_ABSX, size: 3, cycles: 4 },
  252: { ins: INS_IGN, mode: ADDR_ABSX, size: 3, cycles: 4 },
  4: { ins: INS_IGN, mode: ADDR_ZP, size: 2, cycles: 3 },
  68: { ins: INS_IGN, mode: ADDR_ZP, size: 2, cycles: 3 },
  100: { ins: INS_IGN, mode: ADDR_ZP, size: 2, cycles: 3 },
  20: { ins: INS_IGN, mode: ADDR_ZPX, size: 2, cycles: 4 },
  52: { ins: INS_IGN, mode: ADDR_ZPX, size: 2, cycles: 4 },
  84: { ins: INS_IGN, mode: ADDR_ZPX, size: 2, cycles: 4 },
  116: { ins: INS_IGN, mode: ADDR_ZPX, size: 2, cycles: 4 },
  212: { ins: INS_IGN, mode: ADDR_ZPX, size: 2, cycles: 4 },
  244: { ins: INS_IGN, mode: ADDR_ZPX, size: 2, cycles: 4 },
  // SHA (AHX) — Store A & X & (H+1)
  147: { ins: INS_SHA, mode: ADDR_POSTIDXIND, size: 2, cycles: 6 },
  159: { ins: INS_SHA, mode: ADDR_ABSY, size: 3, cycles: 5 },
  // SHS (TAS) — SP = A & X, then store SP & (H+1)
  155: { ins: INS_SHS, mode: ADDR_ABSY, size: 3, cycles: 5 },
  // SHY (SYA) — Store Y & (H+1)
  156: { ins: INS_SHY, mode: ADDR_ABSX, size: 3, cycles: 5 },
  // SHX (SXA) — Store X & (H+1)
  158: { ins: INS_SHX, mode: ADDR_ABSY, size: 3, cycles: 5 },
  // LAE (LAS) — A = X = SP = memory & SP
  187: { ins: INS_LAE, mode: ADDR_ABSY, size: 3, cycles: 4 },
  // ANE (XAA) — A = (A | magic) & X & immediate
  139: { ins: INS_ANE, mode: ADDR_IMM, size: 2, cycles: 2 },
  // LXA — A = X = (A | magic) & immediate
  171: { ins: INS_LXA, mode: ADDR_IMM, size: 2, cycles: 2 }
};
var KIND_READ = 0;
var KIND_WRITE = 1;
var KIND_SPECIAL = 2;
var OP_INS = new Uint8Array(256).fill(255);
var OP_MODE = new Uint8Array(256);
var OP_KIND = new Uint8Array(256);
var OP_STEP = new Uint8Array(256);
var STEP_NONE = 13;
var STEP_WRITE = 6;
for (const key of Object.keys(OPCODE_TABLE)) {
  const op = Number(key);
  const info = OPCODE_TABLE[op];
  OP_INS[op] = info.ins;
  OP_MODE[op] = info.mode;
  let kind = KIND_READ;
  switch (info.ins) {
    case INS_STA:
    case INS_STX:
    case INS_STY:
    case INS_SAX:
    case INS_SHA:
    case INS_SHS:
    case INS_SHX:
    case INS_SHY:
    case INS_ASL:
    case INS_LSR:
    case INS_ROL:
    case INS_ROR:
    case INS_INC:
    case INS_DEC:
    case INS_SLO:
    case INS_SRE:
    case INS_RLA:
    case INS_RRA:
    case INS_DCP:
    case INS_ISC:
      kind = KIND_WRITE;
      break;
    case INS_JSR:
    case INS_BRK:
    case INS_RTI:
    case INS_RTS:
    case INS_PHA:
    case INS_PHP:
    case INS_PLA:
    case INS_PLP:
      kind = KIND_SPECIAL;
      break;
  }
  if (info.mode === ADDR_REL || info.mode === ADDR_IMP || info.mode === ADDR_ACC || info.mode === ADDR_INDABS) {
    kind = KIND_SPECIAL;
  }
  OP_KIND[op] = kind;
  if (kind === KIND_SPECIAL) {
    OP_STEP[op] = STEP_NONE;
  } else if (kind === KIND_WRITE && (info.mode === ADDR_ABSX || info.mode === ADDR_ABSY || info.mode === ADDR_POSTIDXIND)) {
    OP_STEP[op] = info.mode + STEP_WRITE;
  } else {
    OP_STEP[op] = info.mode;
  }
}
var VECTOR_NMI = 65530;
var VECTOR_RESET = 65532;
var VECTOR_IRQ = 65534;
var IRQ_SOURCE_MAPPER = 1;
var IRQ_SOURCE_FRAME = 2;
var IRQ_SOURCE_DMC = 4;
var CPU = class {
  constructor(nes) {
    // IRQ Types (arguments to requestIrq)
    __publicField(this, "IRQ_NORMAL", 0);
    __publicField(this, "IRQ_NMI", 1);
    __publicField(this, "IRQ_RESET", 2);
    this.nes = nes;
    this.mem = new Uint8Array(65536);
    this.mem.fill(255, 0, 8192);
    for (let p = 0; p < 4; p++) {
      let j = p * 2048;
      this.mem[j + 8] = 247;
      this.mem[j + 9] = 239;
      this.mem[j + 10] = 223;
      this.mem[j + 15] = 191;
    }
    this.REG_ACC = 0;
    this.REG_X = 0;
    this.REG_Y = 0;
    this.REG_SP = 0;
    this.REG_PC = 32768;
    this.F_CARRY = 0;
    this.F_ZERO = 1;
    this.F_INTERRUPT = 1;
    this.F_DECIMAL = 0;
    this.F_OVERFLOW = 0;
    this.F_SIGN = 0;
    this.F_BRK = 1;
    this.F_NOTUSED = 1;
    this.cycles = 0;
    this.ppuCycles = 0;
    this.nextEvent = 0;
    this.sideEffects = 0;
    this.predictedReads = 0;
    this.loopPredictedReads = 0;
    this.idleSkip = false;
    this.loopPc = -1;
    this.loopSideEffects = 0;
    this.loopCycles = 0;
    this.loopA = 0;
    this.loopX = 0;
    this.loopY = 0;
    this.loopSP = 0;
    this.loopC = 0;
    this.loopZ = 0;
    this.loopN = 0;
    this.loopV = 0;
    this.loopI = 0;
    this.loopD = 0;
    this.dataBus = 0;
    this.irqFlags = 0;
    this.resetPending = false;
    this.nmiLine = false;
    this.needNmi = false;
    this.prevNeedNmi = false;
    this.runIrq = false;
    this.prevRunIrq = false;
    this.forcedNmi = false;
    this.dmaNeedHalt = false;
    this.dmcDmaRunning = false;
    this.dmcNeedDummy = false;
    this.dmcDmaAbort = false;
    this.oamDmaRunning = false;
    this.oamDmaPage = 0;
    this.lastDmaEndCycle = -1;
    this.abortedDmaCycle = -1;
    this._gameGenieActive = false;
    this.directPrgReads = false;
    this.directReadStart = 65536;
    this.scanlineMapper = false;
    this.ppu = nes.ppu;
    this.papu = nes.papu;
  }
  // ==========================================================================
  // Bus cycles
  // ==========================================================================
  // --- Fast and slow cycles ---
  //
  // Most cycles are reads of RAM or PRG ROM, or writes to RAM, in which
  // nothing but the CPU is involved: no DMA is waiting, the APU has nothing
  // to do but count, the PPU has no event the CPU could notice, and the
  // interrupt lines are quiet. For those, all the per-cycle bookkeeping in
  // _endCycle() would leave everything as it is (apart from the PPU's dot
  // count, which is caught up later), so read() and write() skip it.
  //
  // nextEvent is the first cycle that can't be done this way. It's worked
  // out at the end of every slow cycle (_updateNextEvent()), and anything
  // that changes the state it depends on outside of a slow cycle sets it
  // to 0, so that the next cycle is a slow one and it gets worked out
  // again. Setting it to 0 is always safe.
  // One CPU read cycle.
  read(addr) {
    const c = this.cycles + 1;
    if (c < this.nextEvent) {
      if (addr >= this.directReadStart) {
        this.cycles = c;
        return this.dataBus = this.mem[addr];
      }
      if (addr < 8192) {
        this.cycles = c;
        return this.dataBus = this.mem[addr & 2047];
      }
    }
    return this._readSlow(addr);
  }
  // A read cycle, with everything else that happens in the cycle.
  _readSlow(addr) {
    this.sideEffects++;
    if (this.dmaNeedHalt) {
      this._runDma(addr);
    }
    this.cycles++;
    if (this.cycles >= this.papu.nextEventCycle) {
      this.papu.catchUp(this.cycles);
    }
    let value;
    if (addr < 8192) {
      value = this.dataBus = this.mem[addr & 2047];
    } else if (addr >= 32768 && this.directPrgReads) {
      value = this.dataBus = this.mem[addr];
    } else if (addr === 16405) {
      value = this.nes.mmap.load(addr);
    } else {
      if (addr < 32768 && (addr < 16384 || addr >= 16416 || addr === 16407)) {
        if ((addr & 57351) === 8194) {
          if (this._syncPpuForStatus() && this.lastDmaEndCycle !== this.cycles - 1) {
            this.sideEffects--;
            this.predictedReads++;
          }
        } else {
          this._syncPpu(addr);
        }
      }
      value = this.nes.mmap.load(addr);
      if (this._gameGenieActive && addr >= 32768) {
        value = this.nes.gameGenie.applyCodes(addr, value);
      }
      this.dataBus = value;
    }
    this._endCycle();
    return value;
  }
  // Bring the PPU up to the current cycle before an access that could
  // observe or change its state: PPU registers ($2000-$3FFF), cartridge
  // registers (mappers switch CHR banks or count scanlines) and $4017
  // (the Zapper looks at the screen).
  _syncPpu(addr) {
    const ppu = this.ppu;
    ppu.statusPredValid = false;
    const done = this.cycles - 1;
    ppu.dotTarget += 3 * (done - this.ppuCycles);
    this.ppuCycles = done;
    ppu.catchUp();
    if (addr < 16384 && (addr & 7) <= 2) {
      ppu.nextEventDot = 0;
    }
  }
  // _syncPpu() for a $2002 (PPUSTATUS) read, which often doesn't need the
  // PPU to be caught up. See "$2002 polling" in the PPU.
  // Returns true if the PPU didn't need to be caught up.
  _syncPpuForStatus() {
    const ppu = this.ppu;
    const owed = 3 * (this.cycles - 1 - this.ppuCycles);
    if (ppu.statusPredicted(ppu.dotTarget + owed)) return true;
    this._syncPpu(8194);
    ppu.predictStatus();
    return false;
  }
  // One CPU write cycle. Writes are never interrupted by DMA: if a DMA
  // becomes pending during a write, it waits for the next read cycle.
  write(addr, value) {
    this.sideEffects++;
    const c = this.cycles + 1;
    if (c < this.nextEvent && addr < 8192) {
      this.cycles = c;
      this.dataBus = value;
      this.mem[addr & 2047] = value;
      return;
    }
    this._writeSlow(addr, value);
  }
  _writeSlow(addr, value) {
    if (this.abortedDmaCycle === this.cycles + 1 && this.dmcDmaAbort) {
      this.dmcDmaRunning = false;
      this.dmcDmaAbort = false;
      this.dmaNeedHalt = this.oamDmaRunning;
    }
    this.cycles++;
    if (this.cycles >= this.papu.nextEventCycle) {
      this.papu.catchUp(this.cycles);
    }
    this.dataBus = value;
    if (addr < 8192) {
      this.mem[addr & 2047] = value;
    } else {
      if (addr < 16384 || addr >= 16416) {
        this._syncPpu(addr);
      }
      this.nes.mmap.write(addr, value);
      if (addr >= 32768 && this.scanlineMapper) {
        this.ppu.nextEventDot = 0;
      }
    }
    this._endCycle();
  }
  // Second half of every cycle: advance the PPU 3 dots and sample the
  // interrupt lines at the right moment within the cycle.
  //
  // For speed, the PPU is normally run lazily ("catch-up"): we just add this
  // cycle's 3 dots to its to-do count, and it runs them in a batch the next
  // time anything needs to look at it. If the PPU has an event coming up
  // that the CPU would notice (like VBlank starting), it runs exactly in
  // step for that cycle instead. See PPU.catchUp().
  _endCycle() {
    const ppu = this.ppu;
    ppu.dotTarget += 3 * (this.cycles - this.ppuCycles);
    this.ppuCycles = this.cycles;
    let nmi;
    if (ppu.dotTarget > ppu.nextEventDot) {
      ppu.runCycleExact();
      nmi = ppu.nmiAtPoll;
    } else {
      nmi = ppu.nmiOutput;
    }
    this.prevNeedNmi = this.needNmi;
    if (nmi && !this.nmiLine) {
      this.needNmi = true;
    }
    this.nmiLine = nmi;
    this.prevRunIrq = this.runIrq;
    this.runIrq = this.irqFlags !== 0 && this.F_INTERRUPT === 0;
    this._updateNextEvent();
  }
  // Work out the next cycle that has to be a slow one (see "Fast and slow
  // cycles" above).
  _updateNextEvent() {
    const ppu = this.ppu;
    if (this.dmaNeedHalt || this.dmcDmaAbort || this.needNmi || this.prevNeedNmi || this.runIrq || this.prevRunIrq || this.irqFlags !== 0 && this.F_INTERRUPT === 0 || ppu.nmiOutput !== this.nmiLine) {
      this.nextEvent = 0;
      return;
    }
    let next = this.papu.nextEventCycle;
    const p = this.ppuCycles + Math.floor((ppu.nextEventDot - ppu.dotTarget) / 3) + 1;
    if (p < next) next = p;
    this.nextEvent = next;
  }
  // Give the PPU the dots of the fast cycles since the last slow one, so
  // that it can be caught up from outside the CPU (e.g. for a save state).
  flushPpuCycles() {
    this.ppu.dotTarget += 3 * (this.cycles - this.ppuCycles);
    this.ppuCycles = this.cycles;
  }
  // Read the byte at PC and advance PC.
  _fetch() {
    const pc = this.REG_PC;
    this.REG_PC = pc + 1 & 65535;
    return this.read(pc);
  }
  push(value) {
    this.write(256 | this.REG_SP, value);
    this.REG_SP = this.REG_SP - 1 & 255;
  }
  pull() {
    this.REG_SP = this.REG_SP + 1 & 255;
    return this.read(256 | this.REG_SP);
  }
  // Compatibility alias used by tests and older code.
  load(addr) {
    return this.read(addr);
  }
  // ==========================================================================
  // Interrupt requests from other components
  // ==========================================================================
  // Request an interrupt. IRQ_NORMAL asserts the cartridge IRQ line (it is
  // released automatically when the IRQ is serviced, which matches how the
  // mappers in this codebase use it); IRQ_RESET resets the CPU before the
  // next instruction; IRQ_NMI forces an NMI (used by tests).
  requestIrq(type) {
    this.nextEvent = 0;
    if (type === this.IRQ_NORMAL) {
      this.irqFlags |= IRQ_SOURCE_MAPPER;
    } else if (type === this.IRQ_NMI) {
      this.forcedNmi = true;
      this.needNmi = true;
      this.prevNeedNmi = true;
    } else if (type === this.IRQ_RESET) {
      this.resetPending = true;
    }
  }
  // Release the cartridge IRQ line (mappers call this when the game
  // acknowledges the interrupt).
  clearIrq() {
    this.nextEvent = 0;
    this.irqFlags &= ~IRQ_SOURCE_MAPPER;
  }
  // Assert or release one of the APU's IRQ lines.
  setIrqSource(source, active) {
    this.nextEvent = 0;
    if (active) {
      this.irqFlags |= source;
    } else {
      this.irqFlags &= ~source;
    }
  }
  // True if any interrupt request is outstanding (used by tests).
  get irqRequested() {
    return this.irqFlags !== 0 || this.resetPending || this.forcedNmi;
  }
  set irqRequested(value) {
    this.nextEvent = 0;
    if (!value) {
      this.irqFlags = 0;
      this.resetPending = false;
      this.forcedNmi = false;
    }
  }
  // ==========================================================================
  // DMA
  // ==========================================================================
  //
  // Both DMA units in the 2A03 work by pulling the CPU's RDY line low, which
  // makes the CPU stop on its next *read* cycle (the 6502 ignores RDY during
  // writes). While halted, the CPU keeps repeating that read on the bus, so
  // the address it was about to read gets read several times. Reading some
  // registers twice has visible side effects (e.g. $2007 advances twice),
  // which is exactly what the AccuracyCoin "DMA + $2007 Read" etc. tests
  // check.
  //
  // The DMA unit can only read on "get" cycles and only write on "put"
  // cycles (the APU clock is CPU clock / 2, and each APU cycle has a get
  // half and a put half). So DMAs sometimes need an extra "alignment" cycle.
  //
  // DMC DMA (one byte): halt cycle, dummy cycle, optional alignment cycle,
  //   then the read on a get cycle. 3 or 4 cycles total.
  // OAM DMA (256 bytes): halt cycle, optional alignment cycle, then 256
  //   alternating read (get) / write to $2004 (put) pairs. 513 or 514 cycles.
  // When both are active, the DMC read steals a get cycle from the OAM DMA.
  //
  // See https://www.nesdev.org/wiki/DMA
  // Called by the APU when the DMC needs its next sample byte.
  startDmcDma() {
    this.nextEvent = 0;
    this.dmcDmaRunning = true;
    this.dmcNeedDummy = true;
    this.dmaNeedHalt = true;
  }
  // Called by the APU when the DMC is disabled (via $4015) while a DMA is
  // pending. If the DMA hasn't halted the CPU yet it's cancelled entirely;
  // if it has just halted the CPU it gets aborted (the CPU still loses the
  // halt cycle). See https://www.nesdev.org/wiki/DMA#DMC_DMA_abort
  stopDmcDma() {
    this.nextEvent = 0;
    if (!this.dmcDmaRunning) return;
    if (this.dmaNeedHalt && !this.oamDmaRunning) {
      this.dmcDmaRunning = false;
      this.dmcNeedDummy = false;
      this.dmaNeedHalt = false;
    } else {
      this.dmcDmaAbort = true;
    }
  }
  // A DMC DMA that halts the CPU for one cycle and is then aborted (see
  // ChannelDM._requestDma). Unlike a normal DMA, it isn't delayed by write
  // cycles: if the next cycle is a write, it simply doesn't happen.
  startAbortedDmcDma() {
    this.nextEvent = 0;
    if (this.dmcDmaRunning) return;
    this.dmcDmaRunning = true;
    this.dmcDmaAbort = true;
    this.dmaNeedHalt = true;
    this.abortedDmaCycle = this.cycles + 1;
  }
  // Called when the game writes to $4014.
  startOamDma(page) {
    this.nextEvent = 0;
    this.oamDmaRunning = true;
    this.oamDmaPage = page;
    this.dmaNeedHalt = true;
  }
  // A cycle in which the halted CPU repeats its pending read. Most of the
  // time this is harmless, but for I/O registers it has side effects.
  _haltedRead(addr, skipRead) {
    this.cycles++;
    if (this.cycles >= this.papu.nextEventCycle) {
      this.papu.catchUp(this.cycles);
    }
    if (!skipRead) {
      this._dmaBusRead(addr);
    }
    this._endCycle();
  }
  // Perform a read on the bus during DMA (updates the data bus like a
  // normal read, except for the internal $4015 register).
  _dmaBusRead(addr) {
    let value;
    if (addr < 8192) {
      value = this.mem[addr & 2047];
    } else {
      if (addr < 32768 && (addr < 16384 || addr >= 16416 || addr === 16407)) {
        this._syncPpu(addr);
      }
      value = this.nes.mmap.load(addr);
      if (addr === 16405) return value;
    }
    this.dataBus = value;
    return value;
  }
  // Read performed by a DMA unit for its own purposes (fetching a DMC
  // sample byte or an OAM byte). Returns the value the DMA unit receives.
  //
  // Hardware quirk: inside the 2A03, the readable registers ($4015-$4017)
  // are enabled whenever the *CPU's* address bus is in $4000-$401F, and
  // they only decode the low 5 bits of the address. Normally the DMA units
  // can't see them, but if the CPU was halted while reading from that range
  // (e.g. LDA $4016), then a DMA read from any address whose low 5 bits are
  // $15-$17 also reads the register, colliding with whatever the external
  // memory returns:
  //   - $4015 (APU status): the read clears the frame IRQ flag; the DMA
  //     receives the status (bit 5 is open bus, so it comes from the
  //     external value), but as usual the status doesn't drive the external
  //     data bus, which keeps the external value.
  //   - $4016/$4017 (controllers): the controller drives bits 0-4, the
  //     external value supplies bits 5-7 (normally "open bus").
  // See https://www.nesdev.org/wiki/DMA#Register_conflicts and the
  // AccuracyCoin "APU Register Activation" / "DMC DMA Bus Conflicts" tests.
  _dmaFetch(addr, haltedAddr) {
    this.cycles++;
    if (this.cycles >= this.papu.nextEventCycle) {
      this.papu.catchUp(this.cycles);
    }
    let value;
    if ((haltedAddr & 65504) !== 16384) {
      if (addr >= 16384 && addr <= 16415) {
        value = this.dataBus;
      } else {
        value = this._dmaBusRead(addr);
      }
      this._lastDmaReadAddr = addr;
    } else {
      const internal = 16384 | addr & 31;
      if (internal === 16405) {
        const status = this.nes.mmap.load(16405);
        const external = addr === internal ? this.dataBus : this._dmaBusRead(addr);
        value = status & 223 | external & 32;
      } else if (internal === 16406 || internal === 16407) {
        let port;
        if (this._lastDmaReadAddr === internal) {
          port = this.dataBus;
        } else {
          port = this.nes.mmap.load(internal);
        }
        const external = addr === internal ? this.dataBus : this._dmaBusRead(addr);
        value = this.dataBus = external & 224 | port & 31;
      } else {
        value = this._dmaBusRead(addr);
      }
      this._lastDmaReadAddr = internal;
    }
    this._endCycle();
    return value;
  }
  _dmaWrite(addr, value) {
    this.cycles++;
    if (this.cycles >= this.papu.nextEventCycle) {
      this.papu.catchUp(this.cycles);
    }
    this.dataBus = value;
    this._syncPpu(addr);
    this.nes.mmap.write(addr, value);
    this._endCycle();
  }
  // An OAM DMA in one go, in the usual case where nothing else can happen
  // during it: the CPU was halted reading RAM or ROM (so its repeated reads
  // have no side effects), the source is RAM or ROM, there's no DMC DMA,
  // no interrupt or catch-up event can happen before the end, and the PPU
  // isn't rendering (so OAM writes simply go to OAM[OAMADDR++]). Returns
  // false, having done nothing, if any of that isn't so. The result is the
  // same as the cycle-by-cycle loop in _runDmaCycles().
  _quickOamDma(addr) {
    if (!this.oamDmaRunning || this.dmcDmaRunning || this.dmcDmaAbort) {
      return false;
    }
    const direct = this.directPrgReads;
    if (!(addr < 8192 || addr >= 32768 && direct)) return false;
    const page = this.oamDmaPage;
    if (!(page < 32 || page >= 128 && direct)) return false;
    const ppu = this.ppu;
    if (this.needNmi || this.prevNeedNmi || this.runIrq || this.prevRunIrq || this.irqFlags !== 0 && this.F_INTERRUPT === 0 || ppu.nmiOutput !== this.nmiLine) {
      return false;
    }
    const start = this.cycles;
    const total = (start + 2 & 1) === 0 ? 513 : 514;
    const end = start + total;
    if (this.papu.nextEventCycle <= end) return false;
    const owed = ppu.dotTarget + 3 * (start - this.ppuCycles);
    if (ppu.nextEventDot < owed + 3 * total) return false;
    this.flushPpuCycles();
    ppu.catchUp();
    const notRendering = !ppu.renderingOn && ppu.maskDelay === 0 || ppu.line >= 240 && ppu.line < 261 && ppu._dotsUntil(261, 0) > 3 * (total + 1);
    if (!notRendering) return false;
    const mem = this.mem;
    const mmap = this.nes.mmap;
    const base = page << 8;
    let value = 0;
    for (let i = 0; i < 256; i++) {
      const a = base | i;
      value = mem[a < 8192 ? a & 2047 : a];
      mmap.write(8196, value);
    }
    ppu.statusPredValid = false;
    this._lastDmaReadAddr = base | 255;
    this.dataBus = value;
    this.cycles = end;
    this.oamDmaRunning = false;
    this.sideEffects++;
    return true;
  }
  // Run any pending DMA. Called at the start of a CPU read cycle when a DMA
  // has requested a halt. `addr` is the address the CPU was about to read;
  // the halted CPU keeps putting it on the bus during idle DMA cycles.
  _runDma(addr) {
    this._runDmaCycles(addr);
    this.lastDmaEndCycle = this.cycles;
  }
  _runDmaCycles(addr) {
    this.dmaNeedHalt = false;
    this._lastDmaReadAddr = addr;
    if (this._quickOamDma(addr)) return;
    const isController = addr === 16406 || addr === 16407;
    const skipRepeatReads = isController;
    let skipFirstRead = false;
    if (this.dmcDmaRunning && isController) {
      const dmcAddr = this.nes.papu.dmc.currentAddress;
      if ((dmcAddr & 31) === (addr & 31)) {
        skipFirstRead = true;
      }
    }
    this._haltedRead(addr, skipFirstRead || this.dmcDmaAbort && isController);
    if (this.dmcDmaAbort) {
      this.dmcDmaRunning = false;
      this.dmcDmaAbort = false;
      this.dmcNeedDummy = false;
      if (!this.oamDmaRunning) return;
    }
    let oamCount = 0;
    let oamAddr = 0;
    let oamValue = 0;
    while (this.dmcDmaRunning || this.oamDmaRunning) {
      const getCycle = (this.cycles + 1 & 1) === 0;
      let dmcReady = this.dmcDmaRunning && !this.dmaNeedHalt && !this.dmcNeedDummy;
      if (this.dmcDmaAbort) {
        this.dmcDmaRunning = false;
        this.dmcDmaAbort = false;
        this.dmcNeedDummy = false;
        this.dmaNeedHalt = false;
        dmcReady = false;
      } else if (this.dmaNeedHalt) {
        this.dmaNeedHalt = false;
      } else if (this.dmcNeedDummy) {
        this.dmcNeedDummy = false;
      }
      if (getCycle) {
        if (dmcReady) {
          const dmc = this.nes.papu.dmc;
          const value = this._dmaFetch(dmc.currentAddress, addr);
          this.dmcDmaRunning = false;
          this.dmcDmaAbort = false;
          dmc.dmaComplete(value);
        } else if (this.oamDmaRunning && (oamCount & 1) === 0) {
          oamValue = this._dmaFetch(this.oamDmaPage << 8 | oamAddr, addr);
          oamAddr = oamAddr + 1 & 255;
          oamCount++;
        } else {
          this._haltedRead(addr, skipRepeatReads);
        }
      } else {
        if (this.oamDmaRunning && (oamCount & 1) === 1) {
          this._dmaWrite(8196, oamValue);
          oamCount++;
          if (oamCount === 512) {
            this.oamDmaRunning = false;
          }
        } else {
          this._haltedRead(addr, skipRepeatReads);
        }
      }
    }
  }
  // ==========================================================================
  // Instruction execution
  // ==========================================================================
  // Executes one instruction (plus any interrupt that follows it, and any
  // DMA that interrupts it). Returns the number of CPU cycles that elapsed.
  // If untilFrameEnd is true, keeps going until the PPU has finished the
  // frame (see NES.frame()); doing that in here saves a call per
  // instruction.
  emulate(untilFrameEnd = false) {
    const startCycles = this.cycles;
    this.idleSkip = untilFrameEnd;
    this.loopPc = -1;
    do {
      if (this.resetPending) {
        this.resetPending = false;
        this.sideEffects++;
        this._interruptSequence(VECTOR_RESET);
        continue;
      }
      const opcode = this._fetch();
      const ins = OP_INS[opcode];
      const mode = OP_MODE[opcode];
      let addr = 0;
      let baseHigh = 0;
      let crossed = false;
      const step = OP_STEP[opcode];
      switch (step) {
        case 5: {
          addr = this.REG_PC;
          this.REG_PC = addr + 1 & 65535;
          break;
        }
        case 0: {
          addr = this._fetch();
          break;
        }
        case 6: {
          const base = this._fetch();
          this.read(base);
          addr = base + this.REG_X & 255;
          break;
        }
        case 7: {
          const base = this._fetch();
          this.read(base);
          addr = base + this.REG_Y & 255;
          break;
        }
        case 3: {
          const lo = this._fetch();
          addr = this._fetch() << 8 | lo;
          break;
        }
        case 8:
        case 9:
        case 8 + STEP_WRITE:
        case 9 + STEP_WRITE: {
          const lo = this._fetch();
          baseHigh = this._fetch();
          const base = baseHigh << 8 | lo;
          addr = base + ((step & 1) === 0 ? this.REG_X : this.REG_Y) & 65535;
          crossed = (addr & 65280) !== (base & 65280);
          if (crossed || step > 9) {
            this.read(base & 65280 | addr & 255);
          }
          break;
        }
        case 10: {
          let ptr = this._fetch();
          this.read(ptr);
          ptr = ptr + this.REG_X & 255;
          const lo = this.read(ptr);
          addr = this.read(ptr + 1 & 255) << 8 | lo;
          break;
        }
        case 11:
        case 11 + STEP_WRITE: {
          const ptr = this._fetch();
          const lo = this.read(ptr);
          baseHigh = this.read(ptr + 1 & 255);
          const base = baseHigh << 8 | lo;
          addr = base + this.REG_Y & 65535;
          crossed = (addr & 65280) !== (base & 65280);
          if (crossed || step !== 11) {
            this.read(base & 65280 | addr & 255);
          }
          break;
        }
      }
      let temp;
      let value;
      switch (ins) {
        case 0: {
          this._adc(this.read(addr));
          break;
        }
        case 1: {
          this.REG_ACC &= this.read(addr);
          this.F_SIGN = this.REG_ACC >> 7;
          this.F_ZERO = this.REG_ACC;
          break;
        }
        case 2: {
          if (mode === ADDR_ACC) {
            this.read(this.REG_PC);
            this.REG_ACC = this._asl(this.REG_ACC);
          } else {
            value = this.read(addr);
            this.write(addr, value);
            this.write(addr, this._asl(value));
          }
          break;
        }
        case 3: {
          this._branch(this.F_CARRY === 0);
          break;
        }
        case 4: {
          this._branch(this.F_CARRY !== 0);
          break;
        }
        case 5: {
          this._branch(this.F_ZERO === 0);
          break;
        }
        case 6: {
          value = this.read(addr);
          this.F_SIGN = value >> 7 & 1;
          this.F_OVERFLOW = value >> 6 & 1;
          this.F_ZERO = value & this.REG_ACC;
          break;
        }
        case 7: {
          this._branch(this.F_SIGN !== 0);
          break;
        }
        case 8: {
          this._branch(this.F_ZERO !== 0);
          break;
        }
        case 9: {
          this._branch(this.F_SIGN === 0);
          break;
        }
        case 10: {
          this._fetch();
          this._interruptSequence(VECTOR_IRQ, true);
          break;
        }
        case 11: {
          this._branch(this.F_OVERFLOW === 0);
          break;
        }
        case 12: {
          this._branch(this.F_OVERFLOW !== 0);
          break;
        }
        case 13: {
          this.read(this.REG_PC);
          this.F_CARRY = 0;
          break;
        }
        case 14: {
          this.read(this.REG_PC);
          this.F_DECIMAL = 0;
          break;
        }
        case 15: {
          this.read(this.REG_PC);
          this.F_INTERRUPT = 0;
          this.nextEvent = 0;
          break;
        }
        case 16: {
          this.read(this.REG_PC);
          this.F_OVERFLOW = 0;
          break;
        }
        case 17: {
          this._compare(this.REG_ACC, this.read(addr));
          break;
        }
        case 18: {
          this._compare(this.REG_X, this.read(addr));
          break;
        }
        case 19: {
          this._compare(this.REG_Y, this.read(addr));
          break;
        }
        case 20: {
          value = this.read(addr);
          this.write(addr, value);
          value = value - 1 & 255;
          this.F_SIGN = value >> 7;
          this.F_ZERO = value;
          this.write(addr, value);
          break;
        }
        case 21: {
          this.read(this.REG_PC);
          this.REG_X = this.REG_X - 1 & 255;
          this.F_SIGN = this.REG_X >> 7;
          this.F_ZERO = this.REG_X;
          break;
        }
        case 22: {
          this.read(this.REG_PC);
          this.REG_Y = this.REG_Y - 1 & 255;
          this.F_SIGN = this.REG_Y >> 7;
          this.F_ZERO = this.REG_Y;
          break;
        }
        case 23: {
          this.REG_ACC ^= this.read(addr);
          this.F_SIGN = this.REG_ACC >> 7;
          this.F_ZERO = this.REG_ACC;
          break;
        }
        case 24: {
          value = this.read(addr);
          this.write(addr, value);
          value = value + 1 & 255;
          this.F_SIGN = value >> 7;
          this.F_ZERO = value;
          this.write(addr, value);
          break;
        }
        case 25: {
          this.read(this.REG_PC);
          this.REG_X = this.REG_X + 1 & 255;
          this.F_SIGN = this.REG_X >> 7;
          this.F_ZERO = this.REG_X;
          break;
        }
        case 26: {
          this.read(this.REG_PC);
          this.REG_Y = this.REG_Y + 1 & 255;
          this.F_SIGN = this.REG_Y >> 7;
          this.F_ZERO = this.REG_Y;
          break;
        }
        case 27: {
          if (mode === ADDR_INDABS) {
            const lo = this._fetch();
            const hi = this._fetch();
            const ptr = hi << 8 | lo;
            const pcl = this.read(ptr);
            const pch = this.read(ptr & 65280 | ptr + 1 & 255);
            this.REG_PC = pch << 8 | pcl;
          } else {
            const from = this.REG_PC;
            this.REG_PC = addr;
            if (addr < from) this._idleLoopCheck(addr);
          }
          break;
        }
        case 28: {
          const lo = this._fetch();
          this.read(256 | this.REG_SP);
          this.push(this.REG_PC >> 8);
          this.push(this.REG_PC & 255);
          const hi = this.read(this.REG_PC);
          this.REG_PC = hi << 8 | lo;
          break;
        }
        case 29: {
          this.REG_ACC = this.F_ZERO = this.read(addr);
          this.F_SIGN = this.REG_ACC >> 7;
          break;
        }
        case 30: {
          this.REG_X = this.F_ZERO = this.read(addr);
          this.F_SIGN = this.REG_X >> 7;
          break;
        }
        case 31: {
          this.REG_Y = this.F_ZERO = this.read(addr);
          this.F_SIGN = this.REG_Y >> 7;
          break;
        }
        case 32: {
          if (mode === ADDR_ACC) {
            this.read(this.REG_PC);
            this.REG_ACC = this._lsr(this.REG_ACC);
          } else {
            value = this.read(addr);
            this.write(addr, value);
            this.write(addr, this._lsr(value));
          }
          break;
        }
        case 33: {
          this.read(this.REG_PC);
          break;
        }
        case 34: {
          this.REG_ACC |= this.read(addr);
          this.F_SIGN = this.REG_ACC >> 7;
          this.F_ZERO = this.REG_ACC;
          break;
        }
        case 35: {
          this.read(this.REG_PC);
          this.push(this.REG_ACC);
          break;
        }
        case 36: {
          this.read(this.REG_PC);
          this.push(this.getStatus() | 48);
          break;
        }
        case 37: {
          this.read(this.REG_PC);
          this.read(256 | this.REG_SP);
          this.REG_ACC = this.F_ZERO = this.pull();
          this.F_SIGN = this.REG_ACC >> 7;
          break;
        }
        case 38: {
          this.read(this.REG_PC);
          this.read(256 | this.REG_SP);
          this.setStatusFromStack(this.pull());
          break;
        }
        case 39: {
          if (mode === ADDR_ACC) {
            this.read(this.REG_PC);
            this.REG_ACC = this._rol(this.REG_ACC);
          } else {
            value = this.read(addr);
            this.write(addr, value);
            this.write(addr, this._rol(value));
          }
          break;
        }
        case 40: {
          if (mode === ADDR_ACC) {
            this.read(this.REG_PC);
            this.REG_ACC = this._ror(this.REG_ACC);
          } else {
            value = this.read(addr);
            this.write(addr, value);
            this.write(addr, this._ror(value));
          }
          break;
        }
        case 41: {
          this.read(this.REG_PC);
          this.read(256 | this.REG_SP);
          this.setStatusFromStack(this.pull());
          const pcl = this.pull();
          const pch = this.pull();
          this.REG_PC = pch << 8 | pcl;
          break;
        }
        case 42: {
          this.read(this.REG_PC);
          this.read(256 | this.REG_SP);
          const pcl = this.pull();
          const pch = this.pull();
          this.REG_PC = pch << 8 | pcl;
          this.read(this.REG_PC);
          this.REG_PC = this.REG_PC + 1 & 65535;
          break;
        }
        case 43: {
          this._adc(this.read(addr) ^ 255);
          break;
        }
        case 44: {
          this.read(this.REG_PC);
          this.F_CARRY = 1;
          break;
        }
        case 45: {
          this.read(this.REG_PC);
          this.F_DECIMAL = 1;
          break;
        }
        case 46: {
          this.read(this.REG_PC);
          this.F_INTERRUPT = 1;
          break;
        }
        case 47: {
          this.write(addr, this.REG_ACC);
          break;
        }
        case 48: {
          this.write(addr, this.REG_X);
          break;
        }
        case 49: {
          this.write(addr, this.REG_Y);
          break;
        }
        case 50: {
          this.read(this.REG_PC);
          this.REG_X = this.F_ZERO = this.REG_ACC;
          this.F_SIGN = this.REG_ACC >> 7;
          break;
        }
        case 51: {
          this.read(this.REG_PC);
          this.REG_Y = this.F_ZERO = this.REG_ACC;
          this.F_SIGN = this.REG_ACC >> 7;
          break;
        }
        case 52: {
          this.read(this.REG_PC);
          this.REG_X = this.F_ZERO = this.REG_SP;
          this.F_SIGN = this.REG_SP >> 7;
          break;
        }
        case 53: {
          this.read(this.REG_PC);
          this.REG_ACC = this.F_ZERO = this.REG_X;
          this.F_SIGN = this.REG_X >> 7;
          break;
        }
        case 54: {
          this.read(this.REG_PC);
          this.REG_SP = this.REG_X;
          break;
        }
        case 55: {
          this.read(this.REG_PC);
          this.REG_ACC = this.F_ZERO = this.REG_Y;
          this.F_SIGN = this.REG_Y >> 7;
          break;
        }
        // ---------------- Unofficial opcodes ----------------
        case 56: {
          this.REG_ACC = this._lsr(this.REG_ACC & this.read(addr));
          break;
        }
        case 57: {
          this.REG_ACC &= this.read(addr);
          this.F_SIGN = this.F_CARRY = this.REG_ACC >> 7;
          this.F_ZERO = this.REG_ACC;
          break;
        }
        case 58: {
          temp = this.REG_ACC & this.read(addr);
          this.REG_ACC = (temp >> 1 | this.F_CARRY << 7) & 255;
          this.F_ZERO = this.REG_ACC;
          this.F_SIGN = this.REG_ACC >> 7;
          this.F_CARRY = this.REG_ACC >> 6 & 1;
          this.F_OVERFLOW = (this.REG_ACC >> 6 ^ this.REG_ACC >> 5) & 1;
          break;
        }
        case 59: {
          temp = (this.REG_ACC & this.REG_X) - this.read(addr);
          this.F_CARRY = temp >= 0 ? 1 : 0;
          this.REG_X = this.F_ZERO = temp & 255;
          this.F_SIGN = this.REG_X >> 7;
          break;
        }
        case 60: {
          this.REG_ACC = this.REG_X = this.F_ZERO = this.read(addr);
          this.F_SIGN = this.REG_ACC >> 7;
          break;
        }
        case 61: {
          this.write(addr, this.REG_ACC & this.REG_X);
          break;
        }
        case 62: {
          value = this.read(addr);
          this.write(addr, value);
          value = value - 1 & 255;
          this.write(addr, value);
          this._compare(this.REG_ACC, value);
          break;
        }
        case 63: {
          value = this.read(addr);
          this.write(addr, value);
          value = value + 1 & 255;
          this.write(addr, value);
          this._adc(value ^ 255);
          break;
        }
        case 64: {
          value = this.read(addr);
          this.write(addr, value);
          value = this._rol(value);
          this.write(addr, value);
          this.REG_ACC &= value;
          this.F_SIGN = this.REG_ACC >> 7;
          this.F_ZERO = this.REG_ACC;
          break;
        }
        case 65: {
          value = this.read(addr);
          this.write(addr, value);
          value = this._ror(value);
          this.write(addr, value);
          this._adc(value);
          break;
        }
        case 66: {
          value = this.read(addr);
          this.write(addr, value);
          value = this._asl(value);
          this.write(addr, value);
          this.REG_ACC |= value;
          this.F_SIGN = this.REG_ACC >> 7;
          this.F_ZERO = this.REG_ACC;
          break;
        }
        case 67: {
          value = this.read(addr);
          this.write(addr, value);
          value = this._lsr(value);
          this.write(addr, value);
          this.REG_ACC ^= value;
          this.F_SIGN = this.REG_ACC >> 7;
          this.F_ZERO = this.REG_ACC;
          break;
        }
        case 68: {
          this.read(addr);
          break;
        }
        case 69: {
          this.read(addr);
          break;
        }
        case 71: {
          this._shx(addr, this.REG_ACC & this.REG_X, baseHigh, crossed);
          break;
        }
        case 72: {
          this.REG_SP = this.REG_ACC & this.REG_X;
          this._shx(addr, this.REG_SP, baseHigh, crossed);
          break;
        }
        case 73: {
          this._shx(addr, this.REG_Y, baseHigh, crossed);
          break;
        }
        case 74: {
          this._shx(addr, this.REG_X, baseHigh, crossed);
          break;
        }
        case 75: {
          temp = this.read(addr) & this.REG_SP;
          this.REG_ACC = this.REG_X = this.REG_SP = this.F_ZERO = temp;
          this.F_SIGN = temp >> 7;
          break;
        }
        case 76: {
          this.REG_ACC = this.F_ZERO = (this.REG_ACC | 255) & this.REG_X & this.read(addr);
          this.F_SIGN = this.REG_ACC >> 7;
          break;
        }
        case 77: {
          this.REG_ACC = this.REG_X = this.F_ZERO = (this.REG_ACC | 255) & this.read(addr);
          this.F_SIGN = this.REG_ACC >> 7;
          break;
        }
        default: {
          throw new Error(
            `Game crashed, invalid opcode at address $${(this.REG_PC - 1 & 65535).toString(16)}`
          );
        }
      }
      if (this.prevNeedNmi || this.prevRunIrq) {
        this._interruptSequence(VECTOR_IRQ, false);
      }
    } while (untilFrameEnd && !this.ppu.frameEnded);
    return this.cycles - startCycles;
  }
  // The 7-cycle sequence shared by BRK, IRQ, NMI and reset.
  //
  // For hardware interrupts (IRQ/NMI) the CPU first performs two dummy
  // reads of the next opcode (it fetches it, then throws it away). BRK has
  // already done its two reads (opcode and padding byte).
  //
  // "Interrupt hijacking": the vector address is only chosen after the
  // return address has been pushed. If an NMI is detected by then, the
  // CPU jumps to the NMI handler even if this sequence started as a BRK
  // or IRQ (for BRK, the pushed status still has the B flag set, so the
  // handler can tell). See https://www.nesdev.org/wiki/CPU_interrupts
  _interruptSequence(vector, isBrk) {
    const isReset = vector === VECTOR_RESET;
    if (!isBrk) {
      this.read(this.REG_PC);
      this.read(this.REG_PC);
    }
    if (isReset) {
      this.read(256 | this.REG_SP);
      this.REG_SP = this.REG_SP - 1 & 255;
      this.read(256 | this.REG_SP);
      this.REG_SP = this.REG_SP - 1 & 255;
      this.read(256 | this.REG_SP);
      this.REG_SP = this.REG_SP - 1 & 255;
    } else {
      this.push(this.REG_PC >> 8);
      this.push(this.REG_PC & 255);
      if (this.needNmi) {
        this.needNmi = false;
        this.forcedNmi = false;
        vector = VECTOR_NMI;
      } else if (!isBrk) {
        this.irqFlags &= ~IRQ_SOURCE_MAPPER;
      }
      this.push(this.getStatus() & 207 | (isBrk ? 48 : 32));
    }
    this.F_INTERRUPT = 1;
    const lo = this.read(vector);
    const hi = this.read(vector + 1);
    this.REG_PC = hi << 8 | lo;
    this.prevNeedNmi = false;
    this.prevRunIrq = false;
  }
  // Relative branch. Taken branches take an extra cycle (dummy read of the
  // next opcode), and another if the target is on a different page (dummy
  // read from the address with the un-fixed-up high byte).
  _branch(condition) {
    const offset = this._fetch();
    if (!condition) return;
    if (this.runIrq && !this.prevRunIrq) {
      this.runIrq = false;
    }
    this.read(this.REG_PC);
    const target = this.REG_PC + (offset < 128 ? offset : offset - 256) & 65535;
    if ((target & 65280) !== (this.REG_PC & 65280)) {
      this.read(this.REG_PC & 65280 | target & 255);
    }
    const from = this.REG_PC;
    this.REG_PC = target;
    if (target < from) this._idleLoopCheck(target);
  }
  // --- Idle loops ---
  //
  // Games often wait for the next frame by spinning in a loop like
  //   wait: LDA frameCounter / CMP lastFrame / BEQ wait
  // until the NMI handler changes a variable in RAM. Running those loops
  // takes most of the CPU time in many games, but it's easy to skip them
  // exactly: if an iteration of a loop made no writes and only read RAM
  // and ROM (no I/O registers, and nothing else happened, i.e. all its
  // cycles were fast ones), and left the registers and flags as they were
  // at the start of it, then the next iteration will do exactly the same,
  // and so on, until something outside the CPU happens: an interrupt, DMA,
  // or event (see "Fast and slow cycles"). So we can just add the cycles of
  // as many whole iterations as fit before nextEvent.
  //
  // This is called after a jump or branch backwards, with the new PC. It
  // compares the state with a snapshot taken the last time the same jump
  // was taken.
  _idleLoopCheck(target) {
    if (!this.idleSkip) return;
    if (target === this.loopPc && this.sideEffects === this.loopSideEffects && this.REG_ACC === this.loopA && this.REG_X === this.loopX && this.REG_Y === this.loopY && this.REG_SP === this.loopSP && this.F_CARRY === this.loopC && this.F_ZERO === this.loopZ && this.F_SIGN === this.loopN && this.F_OVERFLOW === this.loopV && this.F_INTERRUPT === this.loopI && this.F_DECIMAL === this.loopD) {
      const length = this.cycles - this.loopCycles;
      let n = Math.floor((this.nextEvent - 1 - this.cycles) / length);
      if (this.predictedReads !== this.loopPredictedReads) {
        const last = this.ppu.statusPredLastCycle(this.ppuCycles);
        const m = Math.floor((last - this.cycles) / length);
        if (m < n) n = m;
        this.loopPredictedReads = this.predictedReads;
      }
      if (n > 0 && n < 1073741824) {
        this.cycles += n * length;
      }
      this.loopCycles = this.cycles;
      return;
    }
    this.loopPc = target;
    this.loopSideEffects = this.sideEffects;
    this.loopPredictedReads = this.predictedReads;
    this.loopCycles = this.cycles;
    this.loopA = this.REG_ACC;
    this.loopX = this.REG_X;
    this.loopY = this.REG_Y;
    this.loopSP = this.REG_SP;
    this.loopC = this.F_CARRY;
    this.loopZ = this.F_ZERO;
    this.loopN = this.F_SIGN;
    this.loopV = this.F_OVERFLOW;
    this.loopI = this.F_INTERRUPT;
    this.loopD = this.F_DECIMAL;
  }
  // SHA/SHX/SHY/SHS: store `value & (H+1)` where H is the high byte of the
  // base address. These are "unstable" opcodes: the H+1 term comes from
  // the address bus being driven during the previous cycle. If indexing
  // crossed a page, the high byte of the write address is also replaced by
  // the stored value. And if a DMA halted the CPU just before the write,
  // the H+1 term is lost and the plain register value is stored.
  // See https://www.nesdev.org/wiki/Programming_with_unofficial_opcodes
  _shx(addr, reg, baseHigh, crossed) {
    let value;
    if (this.lastDmaEndCycle === this.cycles - 1) {
      value = reg;
    } else {
      value = reg & (baseHigh + 1 & 255);
    }
    if (crossed) {
      addr = value << 8 | addr & 255;
    }
    this.write(addr, value);
  }
  // ---------------- ALU helpers ----------------
  _adc(value) {
    const result = this.REG_ACC + value + this.F_CARRY;
    this.F_OVERFLOW = ((this.REG_ACC ^ result) & (value ^ result) & 128) !== 0 ? 1 : 0;
    this.F_CARRY = result > 255 ? 1 : 0;
    this.REG_ACC = this.F_ZERO = result & 255;
    this.F_SIGN = this.REG_ACC >> 7;
  }
  _compare(reg, value) {
    const result = reg - value;
    this.F_CARRY = result >= 0 ? 1 : 0;
    this.F_ZERO = result & 255;
    this.F_SIGN = result >> 7 & 1;
  }
  _asl(value) {
    this.F_CARRY = value >> 7;
    value = value << 1 & 255;
    this.F_SIGN = value >> 7;
    this.F_ZERO = value;
    return value;
  }
  _lsr(value) {
    this.F_CARRY = value & 1;
    value >>= 1;
    this.F_SIGN = 0;
    this.F_ZERO = value;
    return value;
  }
  _rol(value) {
    const result = (value << 1 | this.F_CARRY) & 255;
    this.F_CARRY = value >> 7;
    this.F_SIGN = result >> 7;
    this.F_ZERO = result;
    return result;
  }
  _ror(value) {
    const result = value >> 1 | this.F_CARRY << 7;
    this.F_CARRY = value & 1;
    this.F_SIGN = result >> 7;
    this.F_ZERO = result;
    return result;
  }
  // ---------------- Status register ----------------
  getStatus() {
    return this.F_CARRY | (this.F_ZERO === 0 ? 1 : 0) << 1 | this.F_INTERRUPT << 2 | this.F_DECIMAL << 3 | this.F_BRK << 4 | this.F_NOTUSED << 5 | this.F_OVERFLOW << 6 | this.F_SIGN << 7;
  }
  setStatus(st) {
    this.nextEvent = 0;
    this.F_CARRY = st & 1;
    this.F_ZERO = (st >> 1 & 1) === 1 ? 0 : 1;
    this.F_INTERRUPT = st >> 2 & 1;
    this.F_DECIMAL = st >> 3 & 1;
    this.F_BRK = st >> 4 & 1;
    this.F_NOTUSED = st >> 5 & 1;
    this.F_OVERFLOW = st >> 6 & 1;
    this.F_SIGN = st >> 7 & 1;
  }
  // Set status flags from a value pulled off the stack (PLP, RTI).
  // Bits 4 (B) and 5 (unused) don't exist as physical flags in the
  // 6502 and are ignored when pulling status from the stack.
  // See https://www.nesdev.org/wiki/Status_flags#The_B_flag
  setStatusFromStack(st) {
    this.nextEvent = 0;
    this.F_CARRY = st & 1;
    this.F_ZERO = (st >> 1 & 1) === 1 ? 0 : 1;
    this.F_INTERRUPT = st >> 2 & 1;
    this.F_DECIMAL = st >> 3 & 1;
    this.F_OVERFLOW = st >> 6 & 1;
    this.F_SIGN = st >> 7 & 1;
  }
  // Swap in Game Genie handling when patches are active. Called by
  // GameGenie when patches or enabled state change.
  _updateCartridgeLoader() {
    this._gameGenieActive = this.nes.gameGenie.enabled && this.nes.gameGenie.patches.length > 0;
    this._updatePrgReadPath();
  }
  // Use the fast path for PRG ROM reads unless the mapper handles reads
  // itself or Game Genie codes need to be applied.
  _updatePrgReadPath() {
    const mmap = this.nes.mmap;
    this.directPrgReads = !this._gameGenieActive && !!mmap && mmap.readsPrgFromCpuMem();
    this.directReadStart = this.directPrgReads ? 32768 : 65536;
    this.scanlineMapper = !!mmap && mmap.countsScanlines();
  }
  toJSON() {
    return toJSON(this);
  }
  fromJSON(s) {
    fromJSON(this, s);
    this.ppuCycles = this.cycles;
    this.nextEvent = 0;
  }
};
__publicField(CPU, "JSON_PROPERTIES", [
  "mem",
  "cycles",
  "dataBus",
  "irqFlags",
  "resetPending",
  "nmiLine",
  "needNmi",
  "prevNeedNmi",
  "runIrq",
  "prevRunIrq",
  "dmaNeedHalt",
  "dmcDmaRunning",
  "dmcNeedDummy",
  "dmcDmaAbort",
  "oamDmaRunning",
  "oamDmaPage",
  "lastDmaEndCycle",
  "abortedDmaCycle",
  "forcedNmi",
  "REG_ACC",
  "REG_X",
  "REG_Y",
  "REG_SP",
  "REG_PC",
  "F_CARRY",
  "F_DECIMAL",
  "F_INTERRUPT",
  "F_OVERFLOW",
  "F_SIGN",
  "F_ZERO",
  "F_NOTUSED",
  "F_BRK"
]);
var cpu_default = CPU;

// ../../../tmp/cores/jsnes/src/controller.js
var _Controller = class _Controller {
  constructor() {
    this.state = new Array(8);
    for (let i = 0; i < this.state.length; i++) {
      this.state[i] = 64;
    }
    this.baseA = 64;
    this.baseB = 64;
    this.turboA = false;
    this.turboB = false;
    this.turboToggle = false;
  }
  buttonDown(key) {
    if (key === _Controller.BUTTON_TURBO_A) {
      this.turboA = true;
    } else if (key === _Controller.BUTTON_TURBO_B) {
      this.turboB = true;
    } else {
      this.state[key] = 65;
      if (key === _Controller.BUTTON_A) this.baseA = 65;
      if (key === _Controller.BUTTON_B) this.baseB = 65;
    }
  }
  buttonUp(key) {
    if (key === _Controller.BUTTON_TURBO_A) {
      this.turboA = false;
      this.state[_Controller.BUTTON_A] = this.baseA;
    } else if (key === _Controller.BUTTON_TURBO_B) {
      this.turboB = false;
      this.state[_Controller.BUTTON_B] = this.baseB;
    } else {
      this.state[key] = 64;
      if (key === _Controller.BUTTON_A) this.baseA = 64;
      if (key === _Controller.BUTTON_B) this.baseB = 64;
    }
  }
  // Called once per frame to toggle turbo button states. Produces a ~30 Hz
  // press rate at 60 FPS, matching the fast end of the NES Advantage's
  // adjustable turbo range.
  clock() {
    if (!this.turboA && !this.turboB) return;
    this.turboToggle = !this.turboToggle;
    if (this.turboA) {
      this.state[_Controller.BUTTON_A] = this.turboToggle ? 65 : 64;
    }
    if (this.turboB) {
      this.state[_Controller.BUTTON_B] = this.turboToggle ? 65 : 64;
    }
  }
  toJSON() {
    return toJSON(this);
  }
  fromJSON(s) {
    fromJSON(this, s);
  }
};
__publicField(_Controller, "BUTTON_A", 0);
__publicField(_Controller, "BUTTON_B", 1);
__publicField(_Controller, "BUTTON_SELECT", 2);
__publicField(_Controller, "BUTTON_START", 3);
__publicField(_Controller, "BUTTON_UP", 4);
__publicField(_Controller, "BUTTON_DOWN", 5);
__publicField(_Controller, "BUTTON_LEFT", 6);
__publicField(_Controller, "BUTTON_RIGHT", 7);
// Turbo buttons rapidly toggle A/B each frame while held, simulating the
// extra buttons on the NES Advantage and dogbone controllers.
__publicField(_Controller, "BUTTON_TURBO_A", 8);
__publicField(_Controller, "BUTTON_TURBO_B", 9);
__publicField(_Controller, "JSON_PROPERTIES", [
  "state",
  "baseA",
  "baseB",
  "turboA",
  "turboB",
  "turboToggle"
]);
var Controller = _Controller;
var controller_default = Controller;

// ../../../tmp/cores/jsnes/src/mappers/mapper0.js
var _Mapper0 = class _Mapper0 {
  constructor(nes) {
    this.nes = nes;
    this.joy1StrobeState = 0;
    this.joy2StrobeState = 0;
    this.joypadLastWrite = 0;
    this.joypadOutputBit0 = 0;
    this.joypadLastWriteCycle = -2;
    this.zapperFired = false;
    this.zapperX = null;
    this.zapperY = null;
    this.bgTileOverride = false;
    this.irqClockDot = 260;
  }
  write(address, value) {
    if (address < 8192) {
      this.nes.cpu.mem[address & 2047] = value;
    } else if (address >= 32768) {
    } else if (address >= 24576) {
      this.nes.cpu.mem[address] = value;
      this.nes.opts.onBatteryRamWrite(address, value);
    } else if (address > 16407) {
      this.nes.cpu.mem[address] = value;
    } else if (address > 8199 && address < 16384) {
      this.regWrite(8192 + (address & 7), value);
    } else {
      this.regWrite(address, value);
    }
  }
  writelow(address, value) {
    if (address < 8192) {
      this.nes.cpu.mem[address & 2047] = value;
    } else if (address >= 32768) {
    } else if (address > 16407) {
      this.nes.cpu.mem[address] = value;
    } else if (address > 8199 && address < 16384) {
      this.regWrite(8192 + (address & 7), value);
    } else {
      this.regWrite(address, value);
    }
  }
  // True if this mapper's PRG ROM ($8000-$FFFF) reads simply return
  // cpu.mem[address], i.e. it doesn't override load(). The CPU then reads
  // PRG ROM directly, without calling load().
  readsPrgFromCpuMem() {
    return this.load === _Mapper0.prototype.load;
  }
  load(address) {
    address &= 65535;
    if (address > 16407) {
      if (address < 24576) {
        return this.nes.cpu.dataBus;
      }
      return this.nes.cpu.mem[address];
    } else if (address >= 8192) {
      return this.regLoad(address);
    } else {
      return this.nes.cpu.mem[address & 2047];
    }
  }
  regLoad(address) {
    switch (address >> 12) {
      case 0:
        break;
      case 1:
        break;
      case 2:
      // Fall through to case 3
      case 3:
        switch (address & 7) {
          case 0:
            return this.nes.ppu.openBusLatch;
          case 1:
            return this.nes.ppu.openBusLatch;
          case 2:
            return this.nes.ppu.readStatusRegister();
          case 3:
            return this.nes.ppu.openBusLatch;
          case 4:
            return this.nes.ppu.sramLoad();
          case 5:
            return this.nes.ppu.openBusLatch;
          case 6:
            return this.nes.ppu.openBusLatch;
          case 7:
            return this.nes.ppu.vramLoad();
        }
        break;
      case 4:
        switch (address - 16405) {
          case 0:
            return this.nes.papu.readReg(address);
          case 1:
            return this.joy1Read() & 31 | this.nes.cpu.dataBus & 224;
          case 2: {
            let w = 0;
            if (this.zapperX !== null && this.zapperY !== null) {
              if (!this.nes.ppu.isPixelWhite(this.zapperX, this.zapperY)) {
                w = 1 << 3;
              }
            }
            if (this.zapperFired) {
              w |= 1 << 4;
            }
            return (this.joy2Read() | w) & 31 | this.nes.cpu.dataBus & 224;
          }
        }
        break;
    }
    return this.nes.cpu.dataBus;
  }
  regWrite(address, value) {
    if (address >= 8192 && address <= 16383) {
      this.nes.ppu.openBusLatch = value;
      this.nes.ppu.openBusDecayFrames = 36;
    }
    switch (address) {
      case 8192:
        this.nes.cpu.mem[address] = value;
        this.nes.ppu.updateControlReg1(value);
        break;
      case 8193:
        this.nes.cpu.mem[address] = value;
        this.nes.ppu.updateControlReg2(value);
        break;
      case 8195:
        this.nes.ppu.writeSRAMAddress(value);
        break;
      case 8196:
        this.nes.ppu.sramWrite(value);
        break;
      case 8197:
        this.nes.ppu.scrollWrite(value);
        break;
      case 8198:
        this.nes.ppu.writeVRAMAddress(value);
        break;
      case 8199:
        this.nes.ppu.vramWrite(value);
        break;
      case 16404:
        this.nes.cpu.startOamDma(value);
        break;
      case 16405:
        this.nes.papu.writeReg(address, value);
        break;
      case 16406: {
        let cycle = this.nes.cpu.cycles;
        if (cycle - this.joypadLastWriteCycle > 1) {
          let prevBit = this.joypadLastWrite & 1;
          if (prevBit !== this.joypadOutputBit0) {
            if (this.joypadOutputBit0 === 1 && prevBit === 0) {
              this.joy1StrobeState = 0;
              this.joy2StrobeState = 0;
            }
            this.joypadOutputBit0 = prevBit;
          }
        }
        this.joypadLastWrite = value;
        this.joypadLastWriteCycle = cycle;
        if (!this.nes.papu._isPutCycle()) {
          let newBit = value & 1;
          if (this.joypadOutputBit0 === 1 && newBit === 0) {
            this.joy1StrobeState = 0;
            this.joy2StrobeState = 0;
          }
          this.joypadOutputBit0 = newBit;
        }
        break;
      }
      case 16407:
        this.nes.papu.writeReg(address, value);
        break;
      default:
        if (address >= 16384 && address <= 16407) {
          this.nes.papu.writeReg(address, value);
        }
    }
  }
  // Sync any pending $4016 output that was deferred from odd-cycle writes.
  // Called before reads from $4016/$4017, since reads happen on a later
  // cycle and the APU clock will have ticked by then.
  _syncJoypadOutput() {
    let newBit = this.joypadLastWrite & 1;
    if (newBit !== this.joypadOutputBit0) {
      if (this.joypadOutputBit0 === 1 && newBit === 0) {
        this.joy1StrobeState = 0;
        this.joy2StrobeState = 0;
      }
      this.joypadOutputBit0 = newBit;
    }
  }
  joy1Read() {
    this._syncJoypadOutput();
    if (this.joypadOutputBit0) {
      return this.nes.controllers[1].state[0];
    }
    let ret;
    if (this.joy1StrobeState < 8) {
      ret = this.nes.controllers[1].state[this.joy1StrobeState];
    } else {
      ret = 1;
    }
    if (this.joy1StrobeState < 8) {
      this.joy1StrobeState++;
    }
    return ret;
  }
  joy2Read() {
    this._syncJoypadOutput();
    if (this.joypadOutputBit0) {
      return this.nes.controllers[2].state[0];
    }
    let ret;
    if (this.joy2StrobeState < 8) {
      ret = this.nes.controllers[2].state[this.joy2StrobeState];
    } else {
      ret = 1;
    }
    if (this.joy2StrobeState < 8) {
      this.joy2StrobeState++;
    }
    return ret;
  }
  loadROM() {
    if (!this.nes.rom.valid || this.nes.rom.romCount < 1) {
      throw new Error("NoMapper: Invalid ROM! Unable to load.");
    }
    this.loadPRGROM();
    this.loadCHRROM();
    this.loadBatteryRam();
    this.nes.cpu.requestIrq(this.nes.cpu.IRQ_RESET);
  }
  loadPRGROM() {
    if (this.nes.rom.romCount > 1) {
      this.loadRomBank(0, 32768);
      this.loadRomBank(1, 49152);
    } else {
      this.loadRomBank(0, 32768);
      this.loadRomBank(0, 49152);
    }
  }
  loadCHRROM() {
    if (this.nes.rom.vromCount > 0) {
      if (this.nes.rom.vromCount === 1) {
        this.loadVromBank(0, 0);
        this.loadVromBank(0, 4096);
      } else {
        this.loadVromBank(0, 0);
        this.loadVromBank(1, 4096);
      }
    } else {
    }
  }
  loadBatteryRam() {
    if (this.nes.rom.batteryRam) {
      let ram = this.nes.rom.batteryRam;
      if (ram !== null && ram.length === 8192) {
        copyArrayElements(ram, 0, this.nes.cpu.mem, 24576, 8192);
      }
    }
  }
  loadRomBank(bank, address) {
    bank %= this.nes.rom.romCount;
    copyArrayElements(
      this.nes.rom.rom[bank],
      0,
      this.nes.cpu.mem,
      address,
      16384
    );
  }
  loadVromBank(bank, address) {
    if (this.nes.rom.vromCount === 0) {
      return;
    }
    this.nes.ppu.triggerRendering();
    copyArrayElements(
      this.nes.rom.vrom[bank % this.nes.rom.vromCount],
      0,
      this.nes.ppu.vramMem,
      address,
      4096
    );
    let vromTile = this.nes.rom.vromTile[bank % this.nes.rom.vromCount];
    copyArrayElements(vromTile, 0, this.nes.ppu.ptTile, address >> 4, 256);
  }
  load32kRomBank(bank, address) {
    this.loadRomBank(bank * 2 % this.nes.rom.romCount, address);
    this.loadRomBank((bank * 2 + 1) % this.nes.rom.romCount, address + 16384);
  }
  load8kVromBank(bank4kStart, address) {
    if (this.nes.rom.vromCount === 0) {
      return;
    }
    this.nes.ppu.triggerRendering();
    this.loadVromBank(bank4kStart % this.nes.rom.vromCount, address);
    this.loadVromBank(
      (bank4kStart + 1) % this.nes.rom.vromCount,
      address + 4096
    );
  }
  load1kVromBank(bank1k, address) {
    if (this.nes.rom.vromCount === 0) {
      return;
    }
    this.nes.ppu.triggerRendering();
    let bank4k = Math.floor(bank1k / 4) % this.nes.rom.vromCount;
    let bankoffset = bank1k % 4 * 1024;
    copyArrayElements(
      this.nes.rom.vrom[bank4k],
      bankoffset,
      this.nes.ppu.vramMem,
      address,
      1024
    );
    let vromTile = this.nes.rom.vromTile[bank4k];
    let baseIndex = address >> 4;
    for (let i = 0; i < 64; i++) {
      this.nes.ppu.ptTile[baseIndex + i] = vromTile[(bank1k % 4 << 6) + i];
    }
  }
  load2kVromBank(bank2k, address) {
    if (this.nes.rom.vromCount === 0) {
      return;
    }
    this.nes.ppu.triggerRendering();
    let bank4k = Math.floor(bank2k / 2) % this.nes.rom.vromCount;
    let bankoffset = bank2k % 2 * 2048;
    copyArrayElements(
      this.nes.rom.vrom[bank4k],
      bankoffset,
      this.nes.ppu.vramMem,
      address,
      2048
    );
    let vromTile = this.nes.rom.vromTile[bank4k];
    let baseIndex = address >> 4;
    for (let i = 0; i < 128; i++) {
      this.nes.ppu.ptTile[baseIndex + i] = vromTile[(bank2k % 2 << 7) + i];
    }
  }
  load8kRomBank(bank8k, address) {
    let bank16k = Math.floor(bank8k / 2) % this.nes.rom.romCount;
    let offset = bank8k % 2 * 8192;
    copyArrayElements(
      this.nes.rom.rom[bank16k],
      offset,
      this.nes.cpu.mem,
      address,
      8192
    );
  }
  // Returns true if the PPU can write to the given pattern table address.
  // Most mappers only allow writes when there's no CHR ROM (pure CHR RAM).
  // Mappers with mixed CHR ROM/RAM (e.g. TQROM) override this.
  // eslint-disable-next-line no-unused-vars
  canWriteChr(address) {
    return this.nes.rom.vromCount === 0;
  }
  // Called by the PPU once per rendered scanline (when rendering is
  // enabled), at dot `irqClockDot` (see the constructor).
  clockIrqCounter() {
  }
  // True if this mapper has a scanline counter (overrides
  // clockIrqCounter()).
  countsScanlines() {
    return this.clockIrqCounter !== _Mapper0.prototype.clockIrqCounter;
  }
  // How many more clockIrqCounter() calls until one might raise an IRQ
  // (Infinity if none will). The PPU only has to run in step with the CPU
  // for that one; the others can happen whenever it catches up. Mappers
  // with a scanline counter should override this; by default every call
  // might.
  irqClocksUntilIrq() {
    return this.countsScanlines() ? 1 : Infinity;
  }
  // eslint-disable-next-line no-unused-vars
  latchAccess(address) {
  }
  // Called by the PPU before rendering background tiles for a scanline.
  // Override in mappers that need per-phase CHR bank switching (e.g. MMC5,
  // which uses separate CHR bank sets for sprites vs backgrounds).
  onBgRender() {
  }
  // Called by the PPU before rendering sprites.
  // Override in mappers that need per-phase CHR bank switching.
  onSpriteRender() {
  }
  // Called per-tile during BG rendering when bgTileOverride is true.
  // Returns {tile, attrib} to override the tile and attribute for a
  // background tile, or null to use the default lookup.
  // Used by MMC5 ExRAM mode 1 for per-tile CHR bank selection.
  getBgTileData() {
    return null;
  }
  // Look up a sprite pattern tile by ptTile index (0-511).
  // Default: return from the PPU's current ptTile cache.
  // MMC5 overrides this to look up from Set A's VROM banks directly,
  // since ptTile may have BG data (Set B) loaded during BG rendering.
  // This avoids calling load*VromBank (which triggers triggerRendering).
  getSpritePatternTile(index) {
    return this.nes.ppu.ptTile[index];
  }
  toJSON() {
    return {
      joy1StrobeState: this.joy1StrobeState,
      joy2StrobeState: this.joy2StrobeState,
      joypadLastWrite: this.joypadLastWrite,
      joypadOutputBit0: this.joypadOutputBit0,
      joypadLastWriteCycle: this.joypadLastWriteCycle
    };
  }
  fromJSON(s) {
    var _a;
    this.joy1StrobeState = s.joy1StrobeState;
    this.joy2StrobeState = s.joy2StrobeState;
    this.joypadLastWrite = s.joypadLastWrite;
    this.joypadOutputBit0 = s.joypadOutputBit0 || 0;
    this.joypadLastWriteCycle = (_a = s.joypadLastWriteCycle) != null ? _a : -2;
  }
};
__publicField(_Mapper0, "mapperName", "NROM");
var Mapper0 = _Mapper0;
var mapper0_default = Mapper0;

// ../../../tmp/cores/jsnes/src/tile.js
var Tile = class {
  constructor() {
    this.pix = new Uint8Array(64);
    this.initialized = false;
    this.opaque = new Uint8Array(8);
  }
  setBuffer(scanline) {
    for (let y = 0; y < 8; y++) {
      this.setScanline(y, scanline[y], scanline[y + 8]);
    }
  }
  setScanline(sline, b1, b2) {
    this.initialized = true;
    let tIndex = sline << 3;
    for (let x = 0; x < 8; x++) {
      this.pix[tIndex + x] = (b1 >> 7 - x & 1) + ((b2 >> 7 - x & 1) << 1);
      if (this.pix[tIndex + x] === 0) {
        this.opaque[sline] = false;
      }
    }
  }
  render(buffer, srcx1, srcy1, srcx2, srcy2, dx, dy, palAdd, palette, flipHorizontal, flipVertical, pri, priTable) {
    if (dx < -7 || dx >= 256 || dy < -7 || dy >= 240) {
      return;
    }
    if (dx < 0) {
      srcx1 -= dx;
    }
    if (dx + srcx2 >= 256) {
      srcx2 = 256 - dx;
    }
    if (dy < 0) {
      srcy1 -= dy;
    }
    if (dy + srcy2 >= 240) {
      srcy2 = 240 - dy;
    }
    let fbIndex, tIndex, palIndex, tpri;
    if (!flipHorizontal && !flipVertical) {
      fbIndex = (dy << 8) + dx;
      tIndex = 0;
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          if (x >= srcx1 && x < srcx2 && y >= srcy1 && y < srcy2) {
            palIndex = this.pix[tIndex];
            tpri = priTable[fbIndex];
            if (palIndex !== 0 && pri <= (tpri & 255)) {
              buffer[fbIndex] = palette[palIndex + palAdd];
              tpri = tpri & 3840 | pri;
              priTable[fbIndex] = tpri;
            }
          }
          fbIndex++;
          tIndex++;
        }
        fbIndex -= 8;
        fbIndex += 256;
      }
    } else if (flipHorizontal && !flipVertical) {
      fbIndex = (dy << 8) + dx;
      tIndex = 7;
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          if (x >= srcx1 && x < srcx2 && y >= srcy1 && y < srcy2) {
            palIndex = this.pix[tIndex];
            tpri = priTable[fbIndex];
            if (palIndex !== 0 && pri <= (tpri & 255)) {
              buffer[fbIndex] = palette[palIndex + palAdd];
              tpri = tpri & 3840 | pri;
              priTable[fbIndex] = tpri;
            }
          }
          fbIndex++;
          tIndex--;
        }
        fbIndex -= 8;
        fbIndex += 256;
        tIndex += 16;
      }
    } else if (flipVertical && !flipHorizontal) {
      fbIndex = (dy << 8) + dx;
      tIndex = 56;
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          if (x >= srcx1 && x < srcx2 && y >= srcy1 && y < srcy2) {
            palIndex = this.pix[tIndex];
            tpri = priTable[fbIndex];
            if (palIndex !== 0 && pri <= (tpri & 255)) {
              buffer[fbIndex] = palette[palIndex + palAdd];
              tpri = tpri & 3840 | pri;
              priTable[fbIndex] = tpri;
            }
          }
          fbIndex++;
          tIndex++;
        }
        fbIndex -= 8;
        fbIndex += 256;
        tIndex -= 16;
      }
    } else {
      fbIndex = (dy << 8) + dx;
      tIndex = 63;
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          if (x >= srcx1 && x < srcx2 && y >= srcy1 && y < srcy2) {
            palIndex = this.pix[tIndex];
            tpri = priTable[fbIndex];
            if (palIndex !== 0 && pri <= (tpri & 255)) {
              buffer[fbIndex] = palette[palIndex + palAdd];
              tpri = tpri & 3840 | pri;
              priTable[fbIndex] = tpri;
            }
          }
          fbIndex++;
          tIndex--;
        }
        fbIndex -= 8;
        fbIndex += 256;
      }
    }
  }
  isTransparent(x, y) {
    return this.pix[(y << 3) + x] === 0;
  }
  toJSON() {
    return {
      opaque: Array.from(this.opaque),
      pix: Array.from(this.pix)
    };
  }
  fromJSON(s) {
    this.opaque.set(s.opaque);
    this.pix.set(s.pix);
  }
};
var tile_default = Tile;

// ../../../tmp/cores/jsnes/src/ppu/nametable.js
var NameTable = class {
  constructor(width, height, name) {
    this.width = width;
    this.height = height;
    this.name = name;
    this.tile = new Uint8Array(width * height);
    this.attrib = new Uint8Array(width * height);
  }
  getTileIndex(x, y) {
    return this.tile[y * this.width + x];
  }
  getAttrib(x, y) {
    return this.attrib[y * this.width + x];
  }
  writeAttrib(index, value) {
    let basex = index % 8 * 4;
    let basey = Math.floor(index / 8) * 4;
    let add;
    let tx, ty;
    let attindex;
    for (let sqy = 0; sqy < 2; sqy++) {
      for (let sqx = 0; sqx < 2; sqx++) {
        add = value >> 2 * (sqy * 2 + sqx) & 3;
        for (let y = 0; y < 2; y++) {
          for (let x = 0; x < 2; x++) {
            tx = basex + sqx * 2 + x;
            ty = basey + sqy * 2 + y;
            attindex = ty * this.width + tx;
            this.attrib[attindex] = add << 2 & 12;
          }
        }
      }
    }
  }
  toJSON() {
    return {
      tile: Array.from(this.tile),
      attrib: Array.from(this.attrib)
    };
  }
  fromJSON(s) {
    this.tile.set(s.tile);
    this.attrib.set(s.attrib);
  }
};
var nametable_default = NameTable;

// ../../../tmp/cores/jsnes/src/ppu/palette-table.js
var PaletteTable = class {
  constructor() {
    this.curTable = new Uint32Array(64);
    this.emphTable = new Array(8);
    this.currentEmph = -1;
  }
  loadNTSCPalette() {
    this.curTable = new Uint32Array([5395026, 11796480, 10485760, 11599933, 7602281, 91, 95, 6208, 12048, 543240, 26368, 1196544, 7153664, 0, 0, 0, 12899815, 16728064, 14421538, 16729963, 14090399, 6818519, 6588, 21681, 27227, 35843, 43776, 2918400, 10777088, 0, 0, 0, 16316664, 16755516, 16742785, 16735173, 16730354, 14633471, 4681215, 46327, 57599, 58229, 259115, 7911470, 15065624, 7895160, 0, 0, 16777215, 16773822, 16300216, 16300248, 16758527, 16761855, 13095423, 10148607, 8973816, 8650717, 12122296, 16119980, 16777136, 16308472, 0, 0]);
    this.makeTables();
    this.setEmphasis(0);
  }
  loadPALPalette() {
    this.curTable = new Uint32Array([5395026, 11796480, 10485760, 11599933, 7602281, 91, 95, 6208, 12048, 543240, 26368, 1196544, 7153664, 0, 0, 0, 12899815, 16728064, 14421538, 16729963, 14090399, 6818519, 6588, 21681, 27227, 35843, 43776, 2918400, 10777088, 0, 0, 0, 16316664, 16755516, 16742785, 16735173, 16730354, 14633471, 4681215, 46327, 57599, 58229, 259115, 7911470, 15065624, 7895160, 0, 0, 16777215, 16773822, 16300216, 16300248, 16758527, 16761855, 13095423, 10148607, 8973816, 8650717, 12122296, 16119980, 16777136, 16308472, 0, 0]);
    this.makeTables();
    this.setEmphasis(0);
  }
  makeTables() {
    let r, g, b, col, i, rFactor, gFactor, bFactor;
    for (let emph = 0; emph < 8; emph++) {
      rFactor = 1;
      gFactor = 1;
      bFactor = 1;
      if ((emph & 1) !== 0) {
        gFactor = 0.75;
        bFactor = 0.75;
      }
      if ((emph & 2) !== 0) {
        rFactor = 0.75;
        bFactor = 0.75;
      }
      if ((emph & 4) !== 0) {
        rFactor = 0.75;
        gFactor = 0.75;
      }
      this.emphTable[emph] = new Uint32Array(64);
      for (i = 0; i < 64; i++) {
        col = this.curTable[i];
        r = Math.floor(this.getRed(col) * rFactor);
        g = Math.floor(this.getGreen(col) * gFactor);
        b = Math.floor(this.getBlue(col) * bFactor);
        this.emphTable[emph][i] = this.getRgb(r, g, b);
      }
    }
  }
  setEmphasis(emph) {
    if (emph !== this.currentEmph) {
      this.currentEmph = emph;
      for (let i = 0; i < 64; i++) {
        this.curTable[i] = this.emphTable[emph][i];
      }
    }
  }
  getEntry(yiq) {
    return this.curTable[yiq];
  }
  getRed(rgb) {
    return rgb >> 16 & 255;
  }
  getGreen(rgb) {
    return rgb >> 8 & 255;
  }
  getBlue(rgb) {
    return rgb & 255;
  }
  getRgb(r, g, b) {
    return r << 16 | g << 8 | b;
  }
  loadDefaultPalette() {
    this.curTable[0] = this.getRgb(117, 117, 117);
    this.curTable[1] = this.getRgb(39, 27, 143);
    this.curTable[2] = this.getRgb(0, 0, 171);
    this.curTable[3] = this.getRgb(71, 0, 159);
    this.curTable[4] = this.getRgb(143, 0, 119);
    this.curTable[5] = this.getRgb(171, 0, 19);
    this.curTable[6] = this.getRgb(167, 0, 0);
    this.curTable[7] = this.getRgb(127, 11, 0);
    this.curTable[8] = this.getRgb(67, 47, 0);
    this.curTable[9] = this.getRgb(0, 71, 0);
    this.curTable[10] = this.getRgb(0, 81, 0);
    this.curTable[11] = this.getRgb(0, 63, 23);
    this.curTable[12] = this.getRgb(27, 63, 95);
    this.curTable[13] = this.getRgb(0, 0, 0);
    this.curTable[14] = this.getRgb(0, 0, 0);
    this.curTable[15] = this.getRgb(0, 0, 0);
    this.curTable[16] = this.getRgb(188, 188, 188);
    this.curTable[17] = this.getRgb(0, 115, 239);
    this.curTable[18] = this.getRgb(35, 59, 239);
    this.curTable[19] = this.getRgb(131, 0, 243);
    this.curTable[20] = this.getRgb(191, 0, 191);
    this.curTable[21] = this.getRgb(231, 0, 91);
    this.curTable[22] = this.getRgb(219, 43, 0);
    this.curTable[23] = this.getRgb(203, 79, 15);
    this.curTable[24] = this.getRgb(139, 115, 0);
    this.curTable[25] = this.getRgb(0, 151, 0);
    this.curTable[26] = this.getRgb(0, 171, 0);
    this.curTable[27] = this.getRgb(0, 147, 59);
    this.curTable[28] = this.getRgb(0, 131, 139);
    this.curTable[29] = this.getRgb(0, 0, 0);
    this.curTable[30] = this.getRgb(0, 0, 0);
    this.curTable[31] = this.getRgb(0, 0, 0);
    this.curTable[32] = this.getRgb(255, 255, 255);
    this.curTable[33] = this.getRgb(63, 191, 255);
    this.curTable[34] = this.getRgb(95, 151, 255);
    this.curTable[35] = this.getRgb(167, 139, 253);
    this.curTable[36] = this.getRgb(247, 123, 255);
    this.curTable[37] = this.getRgb(255, 119, 183);
    this.curTable[38] = this.getRgb(255, 119, 99);
    this.curTable[39] = this.getRgb(255, 155, 59);
    this.curTable[40] = this.getRgb(243, 191, 63);
    this.curTable[41] = this.getRgb(131, 211, 19);
    this.curTable[42] = this.getRgb(79, 223, 75);
    this.curTable[43] = this.getRgb(88, 248, 152);
    this.curTable[44] = this.getRgb(0, 235, 219);
    this.curTable[45] = this.getRgb(0, 0, 0);
    this.curTable[46] = this.getRgb(0, 0, 0);
    this.curTable[47] = this.getRgb(0, 0, 0);
    this.curTable[48] = this.getRgb(255, 255, 255);
    this.curTable[49] = this.getRgb(171, 231, 255);
    this.curTable[50] = this.getRgb(199, 215, 255);
    this.curTable[51] = this.getRgb(215, 203, 255);
    this.curTable[52] = this.getRgb(255, 199, 255);
    this.curTable[53] = this.getRgb(255, 199, 219);
    this.curTable[54] = this.getRgb(255, 191, 179);
    this.curTable[55] = this.getRgb(255, 219, 171);
    this.curTable[56] = this.getRgb(255, 231, 163);
    this.curTable[57] = this.getRgb(227, 255, 163);
    this.curTable[58] = this.getRgb(171, 243, 191);
    this.curTable[59] = this.getRgb(179, 255, 207);
    this.curTable[60] = this.getRgb(159, 255, 243);
    this.curTable[61] = this.getRgb(0, 0, 0);
    this.curTable[62] = this.getRgb(0, 0, 0);
    this.curTable[63] = this.getRgb(0, 0, 0);
    this.makeTables();
    this.setEmphasis(0);
  }
};
var palette_table_default = PaletteTable;

// ../../../tmp/cores/jsnes/src/ppu/index.js
var MASK_DELAY = 2;
var PPU = class {
  constructor(nes) {
    // Status flags (bit numbers in $2002):
    __publicField(this, "STATUS_VRAMWRITE", 4);
    __publicField(this, "STATUS_SLSPRITECOUNT", 5);
    __publicField(this, "STATUS_SPRITE0HIT", 6);
    __publicField(this, "STATUS_VBLANK", 7);
    this.nes = nes;
    this.clipToTvSize = true;
    let i;
    this.vramMem = new Uint8Array(32768);
    this.spriteMem = new Uint8Array(256);
    this.oamLineList = new Uint8Array(240 * 8);
    this.oamLineCount = new Uint8Array(240);
    this.oamDirty = true;
    this.oamCacheHeight = 0;
    this.secondaryOAM = new Uint8Array(32).fill(255);
    this.vramMirrorTable = new Uint16Array(32768);
    for (i = 0; i < 32768; i++) {
      this.vramMirrorTable[i] = i;
    }
    this.currentMirroring = -1;
    this.ntable1 = [0, 1, 2, 3];
    this.nameTable = new Array(4);
    for (i = 0; i < 4; i++) {
      this.nameTable[i] = new nametable_default(32, 32, `Nt${i}`);
    }
    this.ptTile = new Array(512);
    for (i = 0; i < 512; i++) {
      this.ptTile[i] = new tile_default();
    }
    this.vramAddress = 0;
    this.vramTmpAddress = 0;
    this.fineX = 0;
    this.firstWrite = true;
    this.vramBufferedReadValue = 0;
    this.sramAddress = 0;
    this.openBusLatch = 0;
    this.openBusDecayFrames = 0;
    this.f_nmiOnVblank = 0;
    this.f_spriteSize = 0;
    this.f_bgPatternTable = 0;
    this.f_spPatternTable = 0;
    this.f_addrInc = 0;
    this.f_nTblAddress = 0;
    this.f_color = 0;
    this.f_spVisibility = 0;
    this.f_bgVisibility = 0;
    this.f_spClipping = 0;
    this.f_bgClipping = 0;
    this.f_dispType = 0;
    this.vblankFlag = 0;
    this.sprite0HitFlag = 0;
    this.spriteOverflowFlag = 0;
    this.nmiOutput = false;
    this.nmiAtPoll = false;
    this.dotTarget = 0;
    this.dotsRun = 0;
    this.nextEventDot = 0;
    this.statusPredValid = false;
    this.statusPredLimit = 0;
    this.nmiSuppressed = false;
    this.frameEnded = false;
    this.line = 241;
    this.dot = 2;
    this.scanline = 0;
    this.oddFrame = false;
    this.renderingOn = false;
    this.maskDelay = 0;
    this.bgShiftLo = 0;
    this.bgShiftHi = 0;
    this.attrShiftLo = 0;
    this.attrShiftHi = 0;
    this.attrLatchLo = 0;
    this.attrLatchHi = 0;
    this.ntByte = 0;
    this.atBits = 0;
    this.ptLo = 0;
    this.ptHi = 0;
    this.secIdx = 0;
    this.secFull = false;
    this.oamLatch = 0;
    this.evalDone = false;
    this.evalOvfStep = 0;
    this.sprite0Next = false;
    this.sprite0Line = false;
    this.evalAligned = false;
    this.oamCorruptPending = false;
    this.oamCorruptRow = 0;
    this.sprCount = 0;
    this.sprLo = new Uint8Array(8);
    this.sprHi = new Uint8Array(8);
    this.sprAttr = new Uint8Array(8);
    this.sprX = new Uint8Array(8);
    this.sprLatchX = new Uint8Array(8);
    this.sprFetchCount = 0;
    this._plainLatch = false;
    this.spriteSkipGlitch = false;
    this.sprLine = new Uint16Array(256);
    this.sprLineValid = false;
    this.sprLineFor = -1;
    this.sprTileMask = 0;
    this.spr0TileMask = 0;
    this.tileIdx = new Int32Array(32);
    this.buffer = new Uint32Array(256 * 240);
    this.palColors = new Uint32Array(32);
    this.pixColors = new Uint32Array(32);
    this.palTable = new palette_table_default();
    this.palTable.loadNTSCPalette();
    this.updateControlReg1(0);
    this.updateControlReg2(0);
  }
  // ==========================================================================
  // Memory mapping
  // ==========================================================================
  // Sets nametable mirroring.
  setMirroring(mirroring) {
    if (mirroring === this.currentMirroring) {
      return;
    }
    this.currentMirroring = mirroring;
    for (let i = 0; i < 32768; i++) {
      this.vramMirrorTable[i] = i;
    }
    this.defineMirrorRegion(16160, 16128, 32);
    this.defineMirrorRegion(16192, 16128, 32);
    this.defineMirrorRegion(16256, 16128, 32);
    this.defineMirrorRegion(16320, 16128, 32);
    this.defineMirrorRegion(12288, 8192, 3840);
    this.defineMirrorRegion(16384, 0, 16384);
    if (mirroring === this.nes.rom.HORIZONTAL_MIRRORING) {
      this.ntable1[0] = 0;
      this.ntable1[1] = 0;
      this.ntable1[2] = 1;
      this.ntable1[3] = 1;
      this.defineMirrorRegion(9216, 8192, 1024);
      this.defineMirrorRegion(11264, 10240, 1024);
    } else if (mirroring === this.nes.rom.VERTICAL_MIRRORING) {
      this.ntable1[0] = 0;
      this.ntable1[1] = 1;
      this.ntable1[2] = 0;
      this.ntable1[3] = 1;
      this.defineMirrorRegion(10240, 8192, 1024);
      this.defineMirrorRegion(11264, 9216, 1024);
    } else if (mirroring === this.nes.rom.SINGLESCREEN_MIRRORING) {
      this.ntable1[0] = 0;
      this.ntable1[1] = 0;
      this.ntable1[2] = 0;
      this.ntable1[3] = 0;
      this.defineMirrorRegion(9216, 8192, 1024);
      this.defineMirrorRegion(10240, 8192, 1024);
      this.defineMirrorRegion(11264, 8192, 1024);
    } else if (mirroring === this.nes.rom.SINGLESCREEN_MIRRORING2) {
      this.ntable1[0] = 1;
      this.ntable1[1] = 1;
      this.ntable1[2] = 1;
      this.ntable1[3] = 1;
      this.defineMirrorRegion(8192, 9216, 1024);
      this.defineMirrorRegion(10240, 9216, 1024);
      this.defineMirrorRegion(11264, 9216, 1024);
    } else {
      this.ntable1[0] = 0;
      this.ntable1[1] = 1;
      this.ntable1[2] = 2;
      this.ntable1[3] = 3;
    }
  }
  // Define a mirrored area in the address lookup table.
  // Assumes the regions don't overlap.
  // The 'to' region is the region that is physically in memory.
  defineMirrorRegion(fromStart, toStart, size) {
    for (let i = 0; i < size; i++) {
      this.vramMirrorTable[fromStart + i] = toStart + i;
    }
  }
  // Reads from PPU memory, taking mirroring into account.
  mirroredLoad(address) {
    return this.vramMem[this.vramMirrorTable[address]];
  }
  // Writes to PPU memory, taking mirroring into account.
  mirroredWrite(address, value) {
    if (address >= 16128 && address < 16160) {
      if ((address & 3) === 0) {
        this.writeMem(address & 16143, value);
        this.writeMem(address & 16143 | 16, value);
      } else {
        this.writeMem(address, value);
      }
    } else {
      this.writeMem(this.vramMirrorTable[address], value);
    }
  }
  // Writes a byte at a physical PPU memory address.
  writeMem(address, value) {
    this.vramMem[address] = value;
    if (address < 8192) {
      this.patternWrite(address, value);
    } else if (address >= 16128 && address < 16160) {
      this._updatePaletteColor(address & 31);
    }
  }
  // Keeps the pre-decoded tile cache in sync with CHR RAM writes.
  patternWrite(address, value) {
    let tileIndex = address >> 4;
    let leftOver = address & 15;
    if (leftOver < 8) {
      this.ptTile[tileIndex].setScanline(
        leftOver,
        value,
        this.vramMem[address + 8]
      );
    } else {
      this.ptTile[tileIndex].setScanline(
        leftOver - 8,
        this.vramMem[address - 8],
        value
      );
    }
  }
  // The old renderer drew lazily and needed to be told before anything
  // that affects rendering changed. This one renders as it goes, so there's
  // nothing to do; kept because mappers call it.
  triggerRendering() {
  }
  // ==========================================================================
  // Palette
  // ==========================================================================
  _updatePaletteColor(index) {
    let value = this.vramMem[16128 + index] & 63;
    if (this.f_dispType !== 0) {
      value &= 48;
    }
    const color = this.palTable.getEntry(value);
    this.palColors[index] = color;
    if (index === 0) {
      for (let i = 0; i < 32; i += 4) this.pixColors[i] = color;
    } else if ((index & 3) !== 0) {
      this.pixColors[index] = color;
    }
  }
  updatePalettes() {
    for (let i = 0; i < 32; i++) {
      this._updatePaletteColor(i);
    }
  }
  // ==========================================================================
  // CPU-facing registers ($2000-$2007)
  // ==========================================================================
  // $2000 (PPUCTRL) write.
  updateControlReg1(value) {
    this.f_nmiOnVblank = value >> 7 & 1;
    this.f_spriteSize = value >> 5 & 1;
    this.f_bgPatternTable = value >> 4 & 1;
    this.f_spPatternTable = value >> 3 & 1;
    this.f_addrInc = value >> 2 & 1;
    this.f_nTblAddress = value & 3;
    this.vramTmpAddress = this.vramTmpAddress & 29695 | (value & 3) << 10;
    this._updateNmiOutput();
  }
  // $2001 (PPUMASK) write.
  updateControlReg2(value) {
    this.f_color = value >> 5 & 7;
    this.f_spVisibility = value >> 4 & 1;
    this.f_bgVisibility = value >> 3 & 1;
    this.f_spClipping = value >> 2 & 1;
    this.f_bgClipping = value >> 1 & 1;
    this.f_dispType = value & 1;
    if (this.f_dispType === 0) {
      this.palTable.setEmphasis(this.f_color);
    }
    this.updatePalettes();
    if (MASK_DELAY === 0) {
      this._applyRenderingEnable();
    } else {
      this.maskDelay = MASK_DELAY;
    }
  }
  // Update the pipeline's "rendering enabled" state from PPUMASK.
  _applyRenderingEnable() {
    const on = this.f_bgVisibility === 1 || this.f_spVisibility === 1;
    if (this.renderingOn && !on) {
      this._materializeSprites();
      this._renderingDisabled();
    }
    this.renderingOn = on;
  }
  // NMI output = VBlank flag AND NMI enable. The CPU samples this line every
  // cycle and fires an NMI on its rising edge. See https://www.nesdev.org/wiki/NMI
  _updateNmiOutput() {
    this.nmiOutput = this.f_nmiOnVblank !== 0 && this.vblankFlag !== 0;
  }
  // Sets one of the $2002 status flags (kept for compatibility).
  setStatusFlag(flag, value) {
    const v = value ? 1 : 0;
    if (flag === this.STATUS_VBLANK) {
      this.vblankFlag = v;
      this._updateNmiOutput();
    } else if (flag === this.STATUS_SPRITE0HIT) {
      this.sprite0HitFlag = v;
    } else if (flag === this.STATUS_SLSPRITECOUNT) {
      this.spriteOverflowFlag = v;
    }
  }
  // $2002 (PPUSTATUS) read.
  readStatusRegister() {
    if (this.line === 241 && this.dot === 1) {
      this.nmiSuppressed = true;
    }
    let value = this.vblankFlag << 7 | this.sprite0HitFlag << 6 | this.spriteOverflowFlag << 5 | this.openBusLatch & 31;
    this.vblankFlag = 0;
    this._updateNmiOutput();
    this.firstWrite = true;
    this.openBusLatch = value;
    this.openBusDecayFrames = 36;
    return value;
  }
  // $2003 (OAMADDR) write.
  writeSRAMAddress(address) {
    this.sramAddress = address;
    this.evalAligned = false;
  }
  // True on the lines where the rendering pipeline is active (the visible
  // lines and the pre-render line) and rendering is enabled.
  _isRenderingLine() {
    return this.renderingOn && (this.line < 240 || this.line === 261);
  }
  // $2004 (OAMDATA) read.
  // While rendering, $2004 returns whatever the sprite logic currently has on
  // its internal OAM data bus, rather than OAM[OAMADDR]:
  //   dots 1-64: secondary OAM is being cleared, so $FF
  //   dots 65-256: the OAM byte at the evaluation's current address
  //   dots 257-320: the secondary OAM byte being fetched for sprites
  // See https://www.nesdev.org/wiki/PPU_registers#OAMDATA
  sramLoad() {
    if (this._isRenderingLine()) {
      const dot = this.dot;
      if (dot >= 1 && dot <= 64) {
        return 255;
      } else if (dot >= 257 && dot <= 320) {
        return this.secondaryOAM[this.secIdx & 31];
      } else if (dot === 0 || dot > 320) {
        return this.secondaryOAM[0];
      }
    }
    return this.spriteMem[this.sramAddress];
  }
  // $2004 (OAMDATA) write.
  sramWrite(value) {
    this.evalAligned = false;
    if (this._isRenderingLine()) {
      this.sramAddress = this.sramAddress + 4 & 252;
      return;
    }
    if ((this.sramAddress & 3) === 2) {
      value &= 227;
    }
    this.spriteMem[this.sramAddress] = value;
    this.oamDirty = true;
    this.sramAddress = this.sramAddress + 1 & 255;
  }
  // $2005 (PPUSCROLL) write.
  scrollWrite(value) {
    if (this.firstWrite) {
      this.vramTmpAddress = this.vramTmpAddress & 32736 | value >> 3;
      this.fineX = value & 7;
    } else {
      this.vramTmpAddress = this.vramTmpAddress & 3103 | (value & 248) << 2 | (value & 7) << 12;
    }
    this.firstWrite = !this.firstWrite;
  }
  // $2006 (PPUADDR) write.
  writeVRAMAddress(value) {
    if (this.firstWrite) {
      this.vramTmpAddress = this.vramTmpAddress & 255 | (value & 63) << 8;
    } else {
      this.vramTmpAddress = this.vramTmpAddress & 32512 | value;
      this.vramAddress = this.vramTmpAddress;
      if (this.vramAddress < 8192) {
        this.nes.mmap.latchAccess(this.vramAddress);
      }
    }
    this.firstWrite = !this.firstWrite;
  }
  // $2007 (PPUDATA) read.
  vramLoad() {
    const address = this.vramAddress & 16383;
    let value;
    if (address <= 16127) {
      value = this.vramBufferedReadValue;
      if (address < 8192) {
        this.vramBufferedReadValue = this.vramMem[address];
        this.nes.mmap.latchAccess(address);
      } else {
        this.vramBufferedReadValue = this.mirroredLoad(address);
      }
    } else {
      let palIdx = address & 31;
      if ((palIdx & 19) === 16) {
        palIdx &= 15;
      }
      value = this.vramMem[16128 + palIdx] & 63 | this.openBusLatch & 192;
      this.vramBufferedReadValue = this.mirroredLoad(address & 12287);
    }
    this._incrementVramAddress();
    return value;
  }
  // $2007 (PPUDATA) write.
  vramWrite(value) {
    const address = this.vramAddress & 16383;
    if (address >= 8192) {
      this.mirroredWrite(address, value);
    } else {
      if (this.nes.mmap.canWriteChr(address)) {
        this.writeMem(address, value);
      }
      this.nes.mmap.latchAccess(address);
    }
    this._incrementVramAddress();
  }
  // Advance v after a $2007 access. Outside rendering, by 1 or 32. During
  // rendering, v is being used as the scroll position, and the access
  // triggers both a coarse X and a Y increment instead.
  // See https://www.nesdev.org/wiki/PPU_scrolling#$2007_reads_and_writes
  _incrementVramAddress() {
    if (this._isRenderingLine()) {
      this._incCoarseX();
      this._incY();
    } else {
      this.vramAddress = this.vramAddress + (this.f_addrInc === 1 ? 32 : 1) & 32767;
    }
  }
  // ==========================================================================
  // Scrolling helpers (operate on v)
  // ==========================================================================
  _incCoarseX() {
    let v = this.vramAddress;
    if ((v & 31) === 31) {
      v = v & ~31 ^ 1024;
    } else {
      v++;
    }
    this.vramAddress = v;
  }
  _incY() {
    let v = this.vramAddress;
    if ((v & 28672) !== 28672) {
      v += 4096;
    } else {
      v &= ~28672;
      let y = (v & 992) >> 5;
      if (y === 29) {
        y = 0;
        v ^= 2048;
      } else if (y === 31) {
        y = 0;
      } else {
        y++;
      }
      v = v & ~992 | y << 5;
    }
    this.vramAddress = v;
  }
  // ==========================================================================
  // The dot clock
  // ==========================================================================
  // --- Catch-up ---
  //
  // The CPU owes the PPU 3 dots per CPU cycle (dotTarget counts them), but
  // the PPU doesn't run them straight away. Running the PPU in batches is
  // much faster than interleaving it with the CPU one cycle at a time, and
  // gives the same result as long as the batches are run before anything
  // looks at or changes the PPU's state. So:
  //   - Before the CPU accesses a PPU register or the cartridge, it calls
  //     catchUp() to run all the dots owed so far.
  //   - The PPU works out when its next "event" is: something the CPU
  //     would notice without accessing a register (the NMI line changing
  //     at the start/end of VBlank, the mapper's scanline counter being
  //     clocked, the end of the frame). On the CPU cycle containing that
  //     dot, runCycleExact() runs the PPU in step with the CPU.
  // See https://www.nesdev.org/wiki/Catch-up
  // Run all the dots owed by the CPU.
  catchUp() {
    const target = this.dotTarget;
    while (this.dotsRun < target) {
      const dot = this.dot;
      if (dot === 0 && this.line < 240 && target - this.dotsRun >= 341 && this.renderingOn && this.maskDelay === 0 && !this.oamCorruptPending) {
        const line = this.line;
        this._renderSpan(line, 1, 257);
        this._spriteFetchSpan(line, 257, 321, false);
        this._prefetchLine(line);
        this.dotsRun += 341;
        this._nextLine();
      } else if (this.line < 240 && dot >= 1 && dot <= 256 && this.renderingOn && this.maskDelay === 0 && !this.oamCorruptPending) {
        let end = dot + (target - this.dotsRun);
        if (end > 257) end = 257;
        this._renderSpan(this.line, dot, end);
        this.dotsRun += end - dot;
        this.dot = end;
      } else if (this.line === 261 && dot >= 2 && dot <= 256 && this.renderingOn && this.maskDelay === 0 && !this.oamCorruptPending) {
        let end = dot + (target - this.dotsRun);
        if (end > 257) end = 257;
        this._preRenderSpan(dot, end);
        this.dotsRun += end - dot;
        this.dot = end;
      } else if (dot >= 257 && dot <= 320 && (this.line < 240 || this.line === 261) && this.renderingOn && this.maskDelay === 0 && !this.oamCorruptPending) {
        let end = dot + (target - this.dotsRun);
        if (end > 321) end = 321;
        this._spriteFetchSpan(this.line, dot, end, this.line === 261);
        this.dotsRun += end - dot;
        this.dot = end;
      } else if (dot >= 321 && (this.line < 240 || this.line === 261 && dot < 339) && this.renderingOn && this.maskDelay === 0 && !this.oamCorruptPending) {
        let end = dot + (target - this.dotsRun);
        const limit = this.line === 261 ? 339 : 341;
        if (end > limit) end = limit;
        this._prefetchSpan(this.line, dot, end);
        this.dotsRun += end - dot;
        if (end === 341) {
          this._nextLine();
        } else {
          this.dot = end;
        }
      } else if (dot === 0 && (this.line < 240 || this.line === 261) && this.renderingOn && this.maskDelay === 0 && !this.oamCorruptPending) {
        this.dotsRun++;
        this.dot = 1;
      } else if (this.line >= 240 && this.line <= 260 && (this.line !== 241 || dot >= 2) && this.maskDelay === 0) {
        const left = 341 - dot;
        const owed = target - this.dotsRun;
        if (owed >= left) {
          this.dotsRun += left;
          this._nextLine();
        } else {
          this.dotsRun += owed;
          this.dot = dot + owed;
        }
      } else {
        this._tick();
        this.dotsRun++;
      }
    }
  }
  // --- $2002 polling ---
  //
  // Games often wait for the sprite 0 hit flag by reading $2002 in a tight
  // loop during rendering. Catching up to every read would split each line
  // into lots of tiny spans. But during the visible lines, the only status
  // flags that can change are sprite 0 hit and sprite overflow, and only at
  // predictable dots: so when the CPU reads $2002, we work out the first
  // dot of the current line on which either could next be set (the
  // "limit"). Reads that happen before the PPU reaches the limit can then
  // be answered without catching up, as the flags will still be as they
  // are now. (Reading $2002 also clears the VBlank flag, which is already
  // clear on these lines, and the write toggle, which rendering doesn't
  // use.)
  //
  // The prediction assumes nothing changes the rendering in the meantime,
  // so the CPU throws it away (statusPredValid = false) on any other PPU
  // register or cartridge access.
  // Can a $2002 read be answered without catching up? `target` is the
  // dotTarget the read would catch up to.
  statusPredicted(target) {
    return this.statusPredValid && target <= this.statusPredLimit;
  }
  // The last CPU cycle on which a $2002 read can be answered from the
  // prediction (see statusPredicted() and CPU._syncPpuForStatus()), or -1.
  statusPredLastCycle(ppuCycles) {
    if (!this.statusPredValid) return -1;
    return ppuCycles + 1 + Math.floor((this.statusPredLimit - this.dotTarget) / 3);
  }
  // Work out the limit (see above) from the current, caught-up, state. It's
  // kept in dotsRun units (statusPredLimit).
  predictStatus() {
    this.statusPredValid = false;
    if (this.maskDelay !== 0) return;
    const line = this.line;
    const dot = this.dot;
    let dots;
    if (line < 240 && this.renderingOn) {
      const limit = this._renderingLineLimit();
      if (limit < 0) return;
      if (limit < 341) {
        dots = limit - dot;
      } else {
        const height = this.f_spriteSize ? 16 : 8;
        if (this.oamDirty || this.oamCacheHeight !== height) {
          this._oamLineCache(height);
        }
        const y0 = this.spriteMem[0];
        let l = line + 1;
        const aligned = dot > 64 ? this.evalAligned : this.sramAddress === 0;
        if (!aligned) l = 240 + 1;
        for (; l < 240; l++) {
          const row = l - 1 - y0;
          if (this.sprite0HitFlag === 0 && row >= 0 && row < height) break;
          if (this.spriteOverflowFlag === 0 && this.oamLineCount[l] >= 8) {
            break;
          }
        }
        if (l > 240) {
          dots = 341 - dot;
        } else if (l === 240) {
          dots = this._dotsUntil(241, 0);
        } else {
          dots = this._dotsUntil(l, 0);
        }
      }
    } else if (line <= 240) {
      dots = this._dotsUntil(241, 0);
    } else if (line < 261 && (line > 241 || dot >= 2)) {
      dots = this._dotsUntil(261, 0);
    } else {
      return;
    }
    this.statusPredValid = true;
    this.statusPredLimit = this.dotsRun + dots;
  }
  // The limit (a dot of the current line, up to 341) for a visible line
  // with rendering enabled, or -1 if it can't be worked out.
  _renderingLineLimit() {
    const dot = this.dot;
    if (this.oamCorruptPending) return -1;
    const mmap = this.nes.mmap;
    if (mmap.bgTileOverride || mmap.latchAccess !== mapper0_default.prototype.latchAccess) {
      return -1;
    }
    let limit = 341;
    if (dot <= 256) {
      if (this.spriteOverflowFlag === 0 && !this._noOverflowPossible()) {
        if (dot >= 66) return -1;
        limit = 66;
      }
      if (this.sprite0HitFlag === 0) {
        if (!this.sprLineValid) {
          if (this.sprCount !== 0 || this.spriteSkipGlitch) return -1;
        } else if (this.f_spVisibility === 1 && this.f_bgVisibility === 1 && this.sprite0Line) {
          const cur = dot === 0 ? 1 : dot;
          let x = this.sprX[0];
          if (x < cur - 1) x = cur - 1;
          let end = this.sprX[0] + 8;
          if (end > 255) end = 255;
          for (; x < end; x++) {
            if ((this.sprLine[x] & 512) !== 0 && (x >= 8 || this.f_spClipping === 1 && this.f_bgClipping === 1) && this._bgOpaqueAt(x, cur)) {
              if (x + 1 < limit) limit = x + 1;
              break;
            }
          }
        }
      }
    }
    return limit;
  }
  // True if the sprite overflow flag can't be set on the current line
  // (when dot <= 256). The flag is only set after secondary OAM is full,
  // and when evaluation starts with OAMADDR = 0 it simply checks each
  // sprite's Y coordinate in turn, so it can only fill up if at least 8
  // sprites are on the next line.
  _noOverflowPossible() {
    if (this.dot > 64) {
      if (!this.evalAligned) return false;
      if (this.evalDone) return true;
      if (this.secFull) return false;
    } else if (this.sramAddress !== 0) {
      return false;
    }
    const oam = this.spriteMem;
    const height = this.f_spriteSize ? 16 : 8;
    const line = this.line;
    let n = 0;
    for (let i = 0; i < 256; i += 4) {
      const row = line - oam[i];
      if (row >= 0 && row < height && ++n === 8) return false;
    }
    return true;
  }
  // Will the background pixel at x (on the current line, x >= cur - 1) be
  // opaque? `cur` (1-256) is the next dot to be run. Works out which tile
  // the pixel comes from and looks at the pattern: that's either already in
  // the shift registers or still to be fetched (from where v will be).
  //
  // Tiles are numbered in the order they're fetched: tiles 0 and 1 are
  // fetched at the end of the previous line, and tile t + 2 during the
  // t-th 8-dot group of this line. At the start of group g the shift
  // registers hold tile g (high byte) and g + 1 (low byte), and pixel x
  // comes from column (x + fineX) & 7 of tile (x + fineX) >> 3.
  _bgOpaqueAt(x, cur) {
    if (x < 8 && this.f_bgClipping !== 1) return false;
    const g = cur - 1 >> 3;
    const shifted = cur - 1 & 7;
    const t = x + this.fineX >> 3;
    const c = x + this.fineX & 7;
    if (t <= g + 1) {
      const b = 15 - (t - g << 3) - c + shifted;
      return ((this.bgShiftLo | this.bgShiftHi) >> b & 1) !== 0;
    }
    let v = this.vramAddress;
    for (let i = g + 2; i < t; i++) {
      v = (v & 31) === 31 ? v & ~31 ^ 1024 : v + 1;
    }
    const nt = this.vramMem[this.vramMirrorTable[8192 | v & 4095]];
    const addr = this.f_bgPatternTable << 12 | nt << 4 | v >> 12;
    return ((this.vramMem[addr] | this.vramMem[addr + 8]) >> 7 - c & 1) !== 0;
  }
  // Run the current CPU cycle's 3 dots exactly in step with the CPU, then
  // work out when the next event is. nmiAtPoll records the NMI output after
  // the first dot of the cycle, which is when the CPU samples it.
  runCycleExact() {
    const target = this.dotTarget;
    this.dotTarget = target - 2;
    this.catchUp();
    this.nmiAtPoll = this.nmiOutput;
    this.dotTarget = target;
    this.catchUp();
    this._scheduleNextEvent();
  }
  // Number of dots from the current position until the PPU reaches
  // (line, dot) for the next time.
  _dotsUntil(line, dot) {
    let d = (line - this.line) * 341 + (dot - this.dot);
    if (d < 0) d += 262 * 341;
    return d;
  }
  // Work out the dot (in dotsRun units) of the next event the CPU might
  // notice. See catchUp().
  _scheduleNextEvent() {
    let d = this._dotsUntil(241, 1);
    let e = this._dotsUntil(261, 1);
    if (e < d) d = e;
    e = this._dotsUntil(261, 339);
    if (e < d) d = e;
    const mmap = this.nes.mmap;
    const clocks = this.renderingOn && mmap ? mmap.irqClocksUntilIrq() : 0;
    if (clocks < Infinity && clocks > 0) {
      const irqDot = mmap.irqClockDot;
      const line = this.line;
      let next;
      if (line < 240) {
        next = this.dot <= irqDot ? line : line + 1;
        if (next === 240) next = 261;
      } else if (line === 261 && this.dot > irqDot) {
        next = 0;
      } else {
        next = 261;
      }
      for (let i = 1; i < clocks && next !== 240; i++) {
        next = next === 261 ? 0 : next + 1;
      }
      if (next !== 240) {
        e = this._dotsUntil(next, irqDot);
        if (e < d) d = e;
      }
    }
    if (this.maskDelay !== 0 && this.maskDelay - 1 < d) {
      d = this.maskDelay - 1;
    }
    this.nextEventDot = this.dotsRun + d;
  }
  // Process one dot.
  _tick() {
    const line = this.line;
    const dot = this.dot;
    if (line < 240) {
      if (this.renderingOn) {
        this._renderingDot(line, dot, false);
      } else {
        if (dot >= 1 && dot <= 256) {
          this._blankPixel(line, dot - 1);
          for (let i = 0; i < this.sprCount; i++) {
            if (this.sprX[i] !== 0) this.sprX[i]--;
          }
        } else if (dot === 340) {
          this._spriteCountersWithRenderingOff();
        }
      }
    } else if (line === 261) {
      if (dot === 1) {
        this.vblankFlag = 0;
        this.sprite0HitFlag = 0;
        this.spriteOverflowFlag = 0;
        this._updateNmiOutput();
      }
      if (this.renderingOn) {
        this._renderingDot(line, dot, true);
      } else if (dot === 340) {
        this._spriteCountersWithRenderingOff();
      }
    } else if (line === 241 && dot === 1) {
      this._startVBlank();
    }
    if (this.maskDelay !== 0 && --this.maskDelay === 0) {
      this._applyRenderingEnable();
    }
    if (dot < 340) {
      if (dot === 339 && line === 261 && this.oddFrame && this.renderingOn) {
        this._nextLine();
        this.spriteSkipGlitch = true;
        this.sprCount = this.sprFetchCount;
        this.sprLineValid = false;
        return;
      }
      this.dot = dot + 1;
    } else {
      this._nextLine();
    }
  }
  _nextLine() {
    this.dot = 0;
    let line = this.line + 1;
    if (line === 262) {
      line = 0;
      this.oddFrame = !this.oddFrame;
    }
    this.line = line;
    this.scanline = line >= 241 ? line - 241 : line + 21;
  }
  _startVBlank() {
    if (!this.nmiSuppressed) {
      this.vblankFlag = 1;
      this._updateNmiOutput();
    }
    this.nmiSuppressed = false;
    if (this.openBusDecayFrames > 0) {
      this.openBusDecayFrames--;
      if (this.openBusDecayFrames === 0) {
        this.openBusLatch = 0;
      }
    }
    this.endFrame();
    this.frameEnded = true;
  }
  // Output a pixel while rendering is disabled: the backdrop color, or if
  // v points into palette RAM, that palette entry (the "background palette
  // hack"). See https://www.nesdev.org/wiki/PPU_palettes
  _blankPixel(line, x) {
    const v = this.vramAddress & 16383;
    const color = v >= 16128 ? this.palColors[v & 31] : this.palColors[0];
    this.buffer[line << 8 | x] = color;
  }
  // One dot of a visible or pre-render line, with rendering enabled.
  _renderingDot(line, dot, isPreRender) {
    if (this.oamCorruptPending) {
      this._performOamCorruption();
    }
    if (dot === 0) return;
    if (dot > 320 && dot === this.nes.mmap.irqClockDot) {
      this.nes.mmap.clockIrqCounter();
    }
    if (dot <= 256) {
      if (!isPreRender) {
        this._renderSpan(line, dot, dot + 1);
      } else {
        this._shiftBg();
        this._bgFetch(dot);
        if (dot === 256) this._incY();
      }
    } else if (dot <= 320) {
      this._spriteFetchSpan(line, dot, dot + 1, isPreRender);
    } else if (dot <= 336) {
      if (dot === 321) this.nes.mmap.onBgRender();
      this._shiftBg();
      this._bgFetch(dot);
    } else if (dot === 337) {
      this.ntByte = this.mirroredLoad(8192 | this.vramAddress & 4095);
    } else if (dot === 339) {
      this.ntByte = this.mirroredLoad(8192 | this.vramAddress & 4095);
    } else if (dot === 340) {
      for (let i = 0; i < 8; i++) {
        this.sprX[i] = this.sprLatchX[i];
      }
      this.sprCount = this.sprFetchCount;
      this._buildSpriteLine(line === 261 ? 0 : line + 1);
    }
  }
  // Dots [from, to) of 321-340 of a visible or pre-render line, with
  // rendering enabled: the same work as _renderingDot() does for them, but
  // with whole tiles fetched at once.
  _prefetchSpan(line, from, to) {
    const mmap = this.nes.mmap;
    const irqDot = mmap.irqClockDot;
    let dot = from;
    while (dot < to) {
      if (dot === irqDot) {
        mmap.clockIrqCounter();
      }
      if (dot <= 336) {
        if (dot === 321) mmap.onBgRender();
        if ((dot & 7) === 1 && dot + 8 <= to && (irqDot <= dot || irqDot >= dot + 8)) {
          this._fetchTile();
          this.bgShiftLo = this.bgShiftLo << 8 & 65280 | this.ptLo;
          this.bgShiftHi = this.bgShiftHi << 8 & 65280 | this.ptHi;
          this.attrShiftLo = this.attrLatchLo ? 255 : 0;
          this.attrShiftHi = this.attrLatchHi ? 255 : 0;
          this.attrLatchLo = this.atBits & 1;
          this.attrLatchHi = this.atBits >> 1;
          this._incCoarseX();
          dot += 8;
          continue;
        }
        this._shiftBg();
        this._bgFetch(dot);
      } else if (dot === 337 || dot === 339) {
        this.ntByte = this.mirroredLoad(8192 | this.vramAddress & 4095);
      } else if (dot === 340) {
        for (let i = 0; i < 8; i++) {
          this.sprX[i] = this.sprLatchX[i];
        }
        this.sprCount = this.sprFetchCount;
        this._buildSpriteLine(line === 261 ? 0 : line + 1);
      }
      dot++;
    }
  }
  // Dots [from, to) of 1-256 of the pre-render line, with rendering
  // enabled: the background fetches happen as on a visible line (see
  // _renderingDot()), but no pixels are output.
  _preRenderSpan(from, to) {
    let dot = from;
    while (dot < to) {
      if ((dot & 7) === 1 && dot + 8 <= to) {
        this._fetchTile();
        this.bgShiftLo = this.bgShiftLo << 8 & 65280 | this.ptLo;
        this.bgShiftHi = this.bgShiftHi << 8 & 65280 | this.ptHi;
        this.attrShiftLo = this.attrLatchLo ? 255 : 0;
        this.attrShiftHi = this.attrLatchHi ? 255 : 0;
        this.attrLatchLo = this.atBits & 1;
        this.attrLatchHi = this.atBits >> 1;
        this._incCoarseX();
        if (dot === 249) this._incY();
        dot += 8;
        continue;
      }
      this._shiftBg();
      this._bgFetch(dot);
      if (dot === 256) this._incY();
      dot++;
    }
  }
  // All of dots 321-340 of a visible line: _prefetchSpan(line, 321, 341),
  // without the per-dot loop.
  _prefetchLine(line) {
    const mmap = this.nes.mmap;
    if (mmap.irqClockDot > 320) {
      this._prefetchSpan(line, 321, 341);
      return;
    }
    mmap.onBgRender();
    for (let t = 0; t < 2; t++) {
      this._fetchTile();
      this.bgShiftLo = this.bgShiftLo << 8 & 65280 | this.ptLo;
      this.bgShiftHi = this.bgShiftHi << 8 & 65280 | this.ptHi;
      this.attrShiftLo = this.attrLatchLo ? 255 : 0;
      this.attrShiftHi = this.attrLatchHi ? 255 : 0;
      this.attrLatchLo = this.atBits & 1;
      this.attrLatchHi = this.atBits >> 1;
      this._incCoarseX();
    }
    this.ntByte = this.mirroredLoad(8192 | this.vramAddress & 4095);
    for (let i = 0; i < 8; i++) {
      this.sprX[i] = this.sprLatchX[i];
    }
    this.sprCount = this.sprFetchCount;
    this._buildSpriteLine(line + 1);
  }
  // The four fetches of a background tile (what _bgFetch() does on dots 1,
  // 3, 5 and 7 of a tile), all at once. They only fill latches.
  _fetchTile() {
    const v = this.vramAddress;
    const vram = this.vramMem;
    const mirror = this.vramMirrorTable;
    const ntByte = vram[mirror[8192 | v & 4095]];
    const at = vram[mirror[9152 | v & 3072 | v >> 4 & 56 | v >> 2 & 7]];
    this.ntByte = ntByte;
    this.atBits = at >> (v >> 4 & 4 | v & 2) & 3;
    const addr = this.f_bgPatternTable << 12 | ntByte << 4 | v >> 12;
    this.ptLo = vram[addr];
    this.ptHi = vram[addr + 8];
    const mmap = this.nes.mmap;
    mmap.latchAccess(addr + 8);
    if (mmap.bgTileOverride) {
      this._mapperBgOverride();
    }
  }
  // --- Sprite line buffer ---
  //
  // Running the 8 sprite output units on every pixel is slow, and as long
  // as rendering stays enabled for the whole line their output is fully
  // determined when the X counters are loaded at dot 340. So we precompute
  // the line's sprite pixels into sprLine[x]:
  //   bits 0-4: palette index (0x10-0x1F), or 0 for no sprite pixel
  //   bit 8:    sprite is behind the background
  //   bit 9:    the pixel comes from sprite 0 (for sprite 0 hit)
  // If rendering is turned off partway through the line, the sprite units
  // stop advancing, which the buffer can't represent. In that case
  // _materializeSprites() works out the state the counters and shift
  // registers would have reached, and the per-dot path (_spritePixel())
  // takes over.
  _buildSpriteLine(forLine) {
    const sprLine = this.sprLine;
    let old = this.sprTileMask;
    if (old === -1) {
      sprLine.fill(0);
    } else {
      while (old !== 0) {
        const tile = 31 - Math.clz32(old);
        old &= ~(1 << tile);
        for (let x = tile << 3, end = x + 8; x < end; x++) sprLine[x] = 0;
      }
    }
    this.sprLineFor = forLine;
    this.sprLineValid = true;
    let mask = 0;
    let spr0Mask = 0;
    for (let i = this.sprCount - 1; i >= 0; i--) {
      let lo = this.sprLo[i];
      let hi = this.sprHi[i];
      if ((lo | hi) === 0) continue;
      const attr = this.sprAttr[i];
      const flags = 16 | (attr & 3) << 2 | (attr & 32) << 3 | (i === 0 && this.sprite0Line ? 512 : 0);
      const x0 = this.sprX[i];
      for (let b = 0; b < 8 && x0 + b < 256; b++) {
        const p = lo >> 7 & 1 | hi >> 6 & 2;
        lo = lo << 1 & 255;
        hi = hi << 1 & 255;
        if (p !== 0) {
          sprLine[x0 + b] = flags | p;
          const bit = 1 << (x0 + b >> 3);
          mask |= bit;
          if (i === 0) spr0Mask |= bit;
        }
      }
    }
    this.sprTileMask = mask;
    this.spr0TileMask = this.sprite0Line ? spr0Mask : 0;
  }
  // Convert the sprite line buffer back into the state of the sprite
  // output units (X counters and shift registers) at the current dot, and
  // stop using the buffer. See _buildSpriteLine().
  _materializeSprites() {
    if (!this.sprLineValid) return;
    this.sprLineValid = false;
    if (this.line !== this.sprLineFor || this.dot > 256) {
      return;
    }
    const done = this.dot > 0 ? this.dot - 1 : 0;
    for (let i = 0; i < this.sprCount; i++) {
      const x0 = this.sprX[i];
      if (done <= x0) {
        this.sprX[i] = x0 - done;
      } else {
        const shift = Math.min(done - x0, 8);
        this.sprX[i] = 0;
        this.sprLo[i] = this.sprLo[i] << shift & 255;
        this.sprHi[i] = this.sprHi[i] << shift & 255;
      }
    }
  }
  // Dots [from, to) of the sprite fetch period (257-320) of a visible or
  // pre-render line, with rendering enabled. Each of the 8 sprites found
  // by evaluation gets 8 dots, in which its secondary OAM bytes are read
  // and its pattern is fetched.
  _spriteFetchSpan(line, from, to, isPreRender) {
    if (from === 257) {
      this._plainLatch = this.nes.mmap.latchAccess === mapper0_default.prototype.latchAccess;
      this.vramAddress = this.vramAddress & 31712 | this.vramTmpAddress & 1055;
      this.secIdx = 0;
      this.sprFetchCount = 0;
      this.sprite0Line = this.sprite0Next;
      this.nes.mmap.onSpriteRender();
    }
    const evalLine = isPreRender ? 261 & 255 : line;
    for (let slot = from - 257 >> 3; slot < 8; slot++) {
      const fetchDot = 264 + (slot << 3);
      if (fetchDot >= to) break;
      if (fetchDot >= from) this._fetchSprite(slot, evalLine);
    }
    this.secIdx = this.secIdx + SEC_IDX_STEPS[to - 257] - SEC_IDX_STEPS[from - 257] & 31;
    if (isPreRender && from <= 304 && to > 280) {
      this.vramAddress = this.vramAddress & 1055 | this.vramTmpAddress & 31712;
    }
    const irqDot = this.nes.mmap.irqClockDot;
    if (irqDot >= from && irqDot < to) {
      this.nes.mmap.clockIrqCounter();
    }
    this.sramAddress = 0;
  }
  // If rendering is disabled when the sprite X counters would be loaded,
  // they're left at 0: once rendering is re-enabled, the sprites are drawn
  // straight away regardless of their X position.
  // (AccuracyCoin "Stale BG Shift Registers" test 4)
  _spriteCountersWithRenderingOff() {
    this.sprLineValid = false;
    this.sprX.fill(0);
    this.sprCount = this.sprFetchCount;
  }
  // Background fetches for dots 1-256 and 321-336. Each 8-dot group fetches
  // one tile: nametable byte (dots 1-2), attribute byte (3-4), pattern low
  // (5-6) and high (7-8) bit planes. At the end of the group the tile is
  // loaded into the shift registers and coarse X is incremented.
  //
  // The shift registers shift on every one of these dots, and each visible
  // pixel is taken from them just before the shift. So a tile loaded at the
  // end of dot 8 has moved into the high (output) half 8 dots later. If
  // rendering is off at the moment of a load, the load is skipped and the
  // "serial in" bits shifted in show up instead (AccuracyCoin "BG Serial In").
  _bgFetch(dot) {
    switch (dot & 7) {
      case 1: {
        this.ntByte = this.mirroredLoad(8192 | this.vramAddress & 4095);
        break;
      }
      case 3: {
        const v = this.vramAddress;
        const at = this.mirroredLoad(
          9152 | v & 3072 | v >> 4 & 56 | v >> 2 & 7
        );
        this.atBits = at >> (v >> 4 & 4 | v & 2) & 3;
        break;
      }
      case 5: {
        const addr = this.f_bgPatternTable << 12 | this.ntByte << 4 | this.vramAddress >> 12;
        this.ptLo = this.vramMem[addr];
        break;
      }
      case 7: {
        const addr = (this.f_bgPatternTable << 12 | this.ntByte << 4 | this.vramAddress >> 12) + 8;
        this.ptHi = this.vramMem[addr];
        const mmap = this.nes.mmap;
        mmap.latchAccess(addr);
        if (mmap.bgTileOverride) {
          this._mapperBgOverride();
        }
        break;
      }
      case 0: {
        this._reloadBg();
        this._incCoarseX();
        break;
      }
    }
  }
  // MMC5 extended attribute mode supplies the tile pattern and palette for
  // each background tile itself.
  _mapperBgOverride() {
    const v = this.vramAddress;
    const data = this.nes.mmap.getBgTileData(
      this.f_bgPatternTable ? 256 : 0,
      this.ntByte,
      v & 31,
      v >> 5 & 31
    );
    if (!data) return;
    const fineY = v >> 12;
    const pix = data.tile.pix;
    let lo = 0;
    let hi = 0;
    for (let i = 0; i < 8; i++) {
      const p = pix[(fineY << 3) + i];
      lo = lo << 1 | p & 1;
      hi = hi << 1 | p >> 1;
    }
    this.ptLo = lo;
    this.ptHi = hi;
    this.atBits = data.attrib >> 2 & 3;
  }
  // Shift the background registers by one pixel. The pattern shifters shift
  // in a 0 (low plane) and a 1 (high plane), which shows up if the PPU is
  // made to skip a reload. The attribute shifters shift in their latch.
  _shiftBg() {
    this.bgShiftLo = this.bgShiftLo << 1 & 65535;
    this.bgShiftHi = (this.bgShiftHi << 1 | 1) & 65535;
    this.attrShiftLo = (this.attrShiftLo << 1 | this.attrLatchLo) & 255;
    this.attrShiftHi = (this.attrShiftHi << 1 | this.attrLatchHi) & 255;
  }
  // Load the fetched tile into the low half of the shift registers.
  _reloadBg() {
    this.bgShiftLo = this.bgShiftLo & 65280 | this.ptLo;
    this.bgShiftHi = this.bgShiftHi & 65280 | this.ptHi;
    this.attrLatchLo = this.atBits & 1;
    this.attrLatchHi = this.atBits >> 1;
  }
  // Process dots [from, to) of a visible line (1 <= from < to <= 257) with
  // rendering enabled: output pixels, run the background pipeline and do
  // the sprite evaluation steps for those dots. This is the hot loop of the
  // whole emulator.
  //
  // Within a span nothing outside the PPU can look at its state (see
  // catchUp()), and the background pipeline and sprite evaluation don't
  // depend on each other (one reads VRAM, the other OAM), so they're run
  // as two separate loops.
  _renderSpan(line, from, to) {
    this._renderBackgroundSpan(line, from, to);
    this._evaluateSpan(line, from, to);
  }
  // Output the pixels for dots [from, to) and run the background pipeline
  // (shift registers and tile fetches). The shift registers are kept in
  // local variables.
  _renderBackgroundSpan(line, from, to) {
    if (!this.sprLineValid && (this.sprCount !== 0 || this.spriteSkipGlitch)) {
      this._renderBackgroundDots(line, from, to);
      return;
    }
    let dot = from;
    while (dot < to) {
      if ((dot & 7) === 1 && dot + 8 <= to) {
        const n = to - dot >> 3;
        this._renderTiles(line, dot, n);
        dot += n << 3;
      } else {
        let end = (dot - 1 | 7) + 2;
        if (end > to) end = to;
        this._renderPartialTile(line, dot, end);
        dot = end;
      }
    }
  }
  // Dots [from, to) of one tile (8-dot group), when the sprites can be
  // drawn from the sprite line buffer (or there are none). Like
  // _renderTiles(), but the shift registers may already have been shifted
  // for the dots of the tile before `from`.
  _renderPartialTile(line, from, to) {
    const n = to - from;
    const x0 = from - 1;
    const sh = 8 - this.fineX;
    let bgLo = this.bgShiftLo;
    let bgHi = this.bgShiftHi;
    let atLo = this.attrShiftLo;
    let atHi = this.attrShiftHi;
    const latLo = this.attrLatchLo;
    const latHi = this.attrLatchHi;
    let idx = SPREAD[(atLo << 8 | (latLo ? 255 : 0)) >> sh & 255] << 2 | SPREAD[(atHi << 8 | (latHi ? 255 : 0)) >> sh & 255] << 3;
    if (this.f_bgVisibility === 1 && (x0 >= 8 || this.f_bgClipping === 1)) {
      idx |= SPREAD[bgLo >> sh & 255] | SPREAD[bgHi >> sh & 255] << 1;
    }
    const buffer = this.buffer;
    const pixColors = this.pixColors;
    const out = line << 8 | x0;
    if (!this.sprLineValid || this.f_spVisibility !== 1 || (this.sprTileMask & 1 << (x0 >> 3)) === 0) {
      for (let k = 0; k < n; k++) {
        buffer[out + k] = pixColors[idx >>> 28 - 4 * k & 15];
      }
    } else {
      const sprLine = this.sprLine;
      const spLeft = this.f_spClipping === 1;
      for (let k = 0; k < n; k++) {
        const x = x0 + k;
        let colorIndex = idx >>> 28 - 4 * k & 15;
        const spr = sprLine[x];
        if (spr !== 0 && (x >= 8 || spLeft)) {
          const opaque = (colorIndex & 3) !== 0;
          if (spr & 512 && opaque && x !== 255) {
            this.sprite0HitFlag = 1;
          }
          if (!opaque || (spr & 256) === 0) {
            colorIndex = spr & 31;
          }
        }
        buffer[out + k] = pixColors[colorIndex];
      }
    }
    const ones = (1 << n) - 1;
    bgLo = bgLo << n & 65535;
    bgHi = (bgHi << n | ones) & 65535;
    atLo = (atLo << n | (latLo ? ones : 0)) & 255;
    atHi = (atHi << n | (latHi ? ones : 0)) & 255;
    for (let dot = from | 1; dot < to; dot += 2) {
      this._bgFetch(dot);
    }
    if ((to & 7) === 1) {
      bgLo = bgLo & 65280 | this.ptLo;
      bgHi = bgHi & 65280 | this.ptHi;
      this.attrLatchLo = this.atBits & 1;
      this.attrLatchHi = this.atBits >> 1;
      this._incCoarseX();
      if (to === 257) this._incY();
    }
    this.bgShiftLo = bgLo;
    this.bgShiftHi = bgHi;
    this.attrShiftLo = atLo;
    this.attrShiftHi = atHi;
  }
  // _renderBackgroundSpan(), one dot at a time, with the sprite output
  // units run on every dot (see _spritePixel()).
  _renderBackgroundDots(line, from, to) {
    let bgLo = this.bgShiftLo;
    let bgHi = this.bgShiftHi;
    let atLo = this.attrShiftLo;
    let atHi = this.attrShiftHi;
    let latLo = this.attrLatchLo;
    let latHi = this.attrLatchHi;
    const fineX = this.fineX;
    const bit = 15 - fineX;
    const abit = 7 - fineX;
    const showBg = this.f_bgVisibility === 1;
    const bgLeft = this.f_bgClipping === 1;
    const palColors = this.palColors;
    const buffer = this.buffer;
    const sprLine = this.sprLine;
    const showSprites = this.f_spVisibility === 1;
    const spLeft = this.f_spClipping === 1;
    const rowBase = line << 8;
    let dot = from;
    while (dot < to) {
      const x = dot - 1;
      let bgPixel = 0;
      if (showBg && (x >= 8 || bgLeft)) {
        const p = bgLo >> bit & 1 | (bgHi >> bit & 1) << 1;
        if (p !== 0) {
          bgPixel = p | (atLo >> abit & 1) << 2 | (atHi >> abit & 1) << 3;
        }
      }
      let colorIndex = bgPixel;
      if (this.sprLineValid) {
        const spr = sprLine[x];
        if (spr !== 0 && showSprites && (x >= 8 || spLeft)) {
          if (spr & 512 && bgPixel !== 0 && x !== 255) {
            this.sprite0HitFlag = 1;
          }
          if (bgPixel === 0 || (spr & 256) === 0) {
            colorIndex = spr & 31;
          }
        }
      } else if (this.sprCount !== 0 || this.spriteSkipGlitch) {
        const spr = this._spritePixel(x, bgPixel);
        if (spr !== 0 && (bgPixel === 0 || (spr & 256) === 0)) {
          colorIndex = spr & 31;
        }
      }
      buffer[rowBase | x] = palColors[colorIndex];
      bgLo = bgLo << 1 & 65535;
      bgHi = (bgHi << 1 | 1) & 65535;
      atLo = (atLo << 1 | latLo) & 255;
      atHi = (atHi << 1 | latHi) & 255;
      if ((dot & 7) === 0) {
        bgLo = bgLo & 65280 | this.ptLo;
        bgHi = bgHi & 65280 | this.ptHi;
        latLo = this.atBits & 1;
        latHi = this.atBits >> 1;
        this._incCoarseX();
        if (dot === 256) this._incY();
      } else if ((dot & 1) === 1) {
        this._bgFetch(dot);
      }
      dot++;
    }
    this.bgShiftLo = bgLo;
    this.bgShiftHi = bgHi;
    this.attrShiftLo = atLo;
    this.attrShiftHi = atHi;
    this.attrLatchLo = latLo;
    this.attrLatchHi = latHi;
  }
  // Render n whole tiles (8 dots each) starting at dot (dot & 7 === 1) of a
  // visible line: the same as running the per-dot background pipeline in
  // _renderBackgroundSpan() for 8n dots, with the state in locals. Only
  // used when the sprites can be drawn from the sprite line buffer (or
  // there are none).
  //
  // Within a tile, the four fetches (nametable, attribute, pattern low and
  // high on dots 1, 3, 5 and 7) only fill latches that the tile's own
  // pixels don't use, so they're done first. Pixel k of the tile is the
  // bit that would be at the top of the shift registers after k shifts.
  _renderTiles(line, dot, n) {
    const vram = this.vramMem;
    const mirror = this.vramMirrorTable;
    const buffer = this.buffer;
    const pixColors = this.pixColors;
    const mmap = this.nes.mmap;
    const override = mmap.bgTileOverride;
    const ptBase = this.f_bgPatternTable << 12;
    const sh = 8 - this.fineX;
    const showBg = this.f_bgVisibility === 1;
    const bgLeft = this.f_bgClipping === 1;
    const tileIdx = this.tileIdx;
    const rowBase = line << 8;
    let v = this.vramAddress;
    let bgLo = this.bgShiftLo;
    let bgHi = this.bgShiftHi;
    let atLo = this.attrShiftLo;
    let atHi = this.attrShiftHi;
    let latLo = this.attrLatchLo;
    let latHi = this.attrLatchHi;
    let ntByte = this.ntByte;
    let atBits = this.atBits;
    let ptLo = this.ptLo;
    let ptHi = this.ptHi;
    let ntBase = mirror[8192 | v & 3072];
    for (let t = 0; t < n; t++, dot += 8) {
      ntByte = vram[ntBase | v & 1023];
      if ((v & 1) === 0 || t === 0 || override) {
        const at = vram[ntBase | 960 | v >> 4 & 56 | v >> 2 & 7];
        atBits = at >> (v >> 4 & 4 | v & 2) & 3;
      }
      const addr = ptBase | ntByte << 4 | v >> 12;
      ptLo = vram[addr];
      ptHi = vram[addr + 8];
      mmap.latchAccess(addr + 8);
      if (override) {
        this.vramAddress = v;
        this.ntByte = ntByte;
        this.ptLo = ptLo;
        this.ptHi = ptHi;
        this.atBits = atBits;
        this._mapperBgOverride();
        ptLo = this.ptLo;
        ptHi = this.ptHi;
        atBits = this.atBits;
      }
      const x0 = dot - 1;
      const out = rowBase | x0;
      const lo = bgLo >> sh & 255;
      const hi = bgHi >> sh & 255;
      if ((lo | hi) === 0 || !showBg || x0 < 8 && !bgLeft) {
        const backdrop = pixColors[0];
        buffer[out] = backdrop;
        buffer[out + 1] = backdrop;
        buffer[out + 2] = backdrop;
        buffer[out + 3] = backdrop;
        buffer[out + 4] = backdrop;
        buffer[out + 5] = backdrop;
        buffer[out + 6] = backdrop;
        buffer[out + 7] = backdrop;
        tileIdx[x0 >> 3] = 0;
      } else {
        const idx = SPREAD[(atLo << 8 | (latLo ? 255 : 0)) >> sh & 255] << 2 | SPREAD[(atHi << 8 | (latHi ? 255 : 0)) >> sh & 255] << 3 | SPREAD[lo] | SPREAD[hi] << 1;
        buffer[out] = pixColors[idx >>> 28];
        buffer[out + 1] = pixColors[idx >>> 24 & 15];
        buffer[out + 2] = pixColors[idx >>> 20 & 15];
        buffer[out + 3] = pixColors[idx >>> 16 & 15];
        buffer[out + 4] = pixColors[idx >>> 12 & 15];
        buffer[out + 5] = pixColors[idx >>> 8 & 15];
        buffer[out + 6] = pixColors[idx >>> 4 & 15];
        buffer[out + 7] = pixColors[idx & 15];
        tileIdx[x0 >> 3] = idx;
      }
      bgLo = bgLo << 8 & 65280 | ptLo;
      bgHi = bgHi << 8 & 65280 | ptHi;
      atLo = latLo ? 255 : 0;
      atHi = latHi ? 255 : 0;
      latLo = atBits & 1;
      latHi = atBits >> 1;
      if ((v & 31) === 31) {
        v = v & ~31 ^ 1024;
        ntBase = mirror[8192 | v & 3072];
      } else {
        v++;
      }
      if (dot === 249) {
        this.vramAddress = v;
        this._incY();
        v = this.vramAddress;
      }
    }
    this.vramAddress = v;
    this.bgShiftLo = bgLo;
    this.bgShiftHi = bgHi;
    this.attrShiftLo = atLo;
    this.attrShiftHi = atHi;
    this.attrLatchLo = latLo;
    this.attrLatchHi = latHi;
    this.ntByte = ntByte;
    this.atBits = atBits;
    this.ptLo = ptLo;
    this.ptHi = ptHi;
    if (this.sprLineValid && this.f_spVisibility === 1) {
      const start = (dot - 1 >> 3) - n;
      const run = n >= 32 ? -1 : (1 << n) - 1 << start;
      const mask = this.sprTileMask & run;
      if (mask !== 0) this._drawSpriteTiles(line, mask);
    }
  }
  // Draw the sprite pixels (from the sprite line buffer) in the tiles in
  // `mask` (bit k = x from 8k to 8k + 7), over the background pixels
  // _renderTiles() has just drawn there, whose palette indexes are in
  // tileIdx. Also detects sprite 0 hits.
  _drawSpriteTiles(line, mask) {
    const buffer = this.buffer;
    const pixColors = this.pixColors;
    const sprLine = this.sprLine;
    const tileIdx = this.tileIdx;
    const rowBase = line << 8;
    if (this.f_spClipping !== 1) {
      mask &= ~1;
    }
    while (mask !== 0) {
      const tile = 31 - Math.clz32(mask);
      mask &= ~(1 << tile);
      const idx = tileIdx[tile];
      const x0 = tile << 3;
      for (let k = 0; k < 8; k++) {
        const spr = sprLine[x0 + k];
        if (spr !== 0 && ((spr & 256) === 0 || (idx >>> 28 - 4 * k & 3) === 0)) {
          buffer[rowBase + x0 + k] = pixColors[spr & 31];
        }
      }
      if ((this.spr0TileMask & 1 << tile) !== 0 && this.sprite0HitFlag === 0) {
        for (let k = 0; k < 8; k++) {
          if ((sprLine[x0 + k] & 512) !== 0 && (idx >>> 28 - 4 * k & 3) !== 0 && x0 + k !== 255) {
            this.sprite0HitFlag = 1;
          }
        }
      }
    }
  }
  // Sprite evaluation (for the next line) for dots [from, to).
  _evaluateSpan(line, from, to) {
    if (from === 1 && to === 257) {
      this.secondaryOAM.fill(255);
      this._startEvaluation();
      this._evaluateWindow(line);
      return;
    }
    let dot = from;
    for (; dot < to && dot <= 64; dot++) {
      if ((dot & 1) === 0) {
        this.secondaryOAM[(dot >> 1) - 1] = 255;
        this.secIdx = dot >> 1 & 31;
        if (dot === 64) {
          this._startEvaluation();
        }
      }
    }
    if (dot >= to) return;
    if (dot === 65 && to === 257) {
      this._evaluateWindow(line);
    } else {
      this._evaluateRange(line, dot, to);
    }
  }
  // Sprite pixel at x (0-255). Returns 0 if no sprite pixel; otherwise the
  // palette index (0x10-0x1F) plus 0x100 if the sprite is behind the
  // background. Also detects sprite 0 hits against bgPixel.
  //
  // Each slot's X counter counts down to 0, then the slot shifts out its 8
  // pixels. The lowest-numbered opaque slot wins.
  _spritePixel(x, bgPixel) {
    let result = 0;
    const count = this.sprCount;
    const glitch = this.spriteSkipGlitch;
    this.spriteSkipGlitch = false;
    const showSprites = this.f_spVisibility === 1 && (x >= 8 || this.f_spClipping === 1);
    const sprX = this.sprX;
    const sprLo = this.sprLo;
    const sprHi = this.sprHi;
    for (let i = 0; i < count; i++) {
      if (sprX[i] !== 0 && !glitch) {
        sprX[i]--;
        continue;
      }
      const p = sprLo[i] >> 7 & 1 | sprHi[i] >> 6 & 2;
      sprLo[i] = sprLo[i] << 1;
      sprHi[i] = sprHi[i] << 1;
      if (glitch && this.sprLatchX[i] !== 0) {
        sprX[i] = this.sprLatchX[i] - 1;
      }
      if (p === 0 || !showSprites) continue;
      if (i === 0 && this.sprite0Line && bgPixel !== 0 && x !== 255) {
        this.sprite0HitFlag = 1;
      }
      if (result === 0) {
        const attr = this.sprAttr[i];
        result = 16 | p | (attr & 3) << 2 | (attr & 32) << 3;
      }
    }
    return result;
  }
  // ==========================================================================
  // Sprite evaluation
  // ==========================================================================
  //
  // From dot 65 to 256 of each visible line, the PPU scans OAM for sprites
  // that will be on the next line. On odd dots it reads a byte from
  // OAM[OAMADDR]; on even dots it processes that byte. This emulates the
  // byte-level state machine, including what happens when OAMADDR isn't a
  // multiple of 4 ("misaligned OAM") and the famous sprite overflow bug.
  // See https://www.nesdev.org/wiki/PPU_sprite_evaluation and the
  // AccuracyCoin "Misaligned OAM Behavior" test for the details.
  _startEvaluation() {
    this.evalAligned = this.sramAddress === 0;
    this.secIdx = 0;
    this.secFull = false;
    this.evalDone = false;
    this.evalOvfStep = 0;
    this.sprite0Next = false;
  }
  // The whole of sprite evaluation (dots 65-256) in one go: the same state
  // machine as _evaluateRange(), with shortcuts.
  _evaluateWindow(line) {
    const oam = this.spriteMem;
    const sec = this.secondaryOAM;
    const height = this.f_spriteSize ? 16 : 8;
    let addr = this.sramAddress;
    let secIdx = this.secIdx;
    let secFull = this.secFull;
    let done = this.evalDone;
    let ovfStep = this.evalOvfStep;
    let latch = this.oamLatch;
    let dot = 66;
    if (addr === 0) {
      if (this.oamDirty || this.oamCacheHeight !== height) {
        this._oamLineCache(height);
      }
      const list = this.oamLineList;
      const base = line << 3;
      const n = this.oamLineCount[line];
      for (let k = 0; k < n; k++) {
        const a = list[base + k] << 2;
        const b = k << 2;
        sec[b] = oam[a];
        sec[b + 1] = oam[a + 1];
        sec[b + 2] = oam[a + 2];
        sec[b + 3] = oam[a + 3];
      }
      if (n !== 0 && list[base] === 0) this.sprite0Next = true;
      let i;
      let steps;
      if (n === 8) {
        i = list[base + 7] + 1;
        steps = i + 3 * 8;
      } else {
        i = 64;
        steps = 64 + 3 * n;
        if (n === 0 || list[base + n - 1] !== 63) sec[n << 2] = oam[252];
      }
      addr = i << 2;
      dot = 66 + 2 * steps;
      secIdx = n << 2 & 31;
      if (n === 8) secFull = true;
      if (addr > 255) {
        done = true;
        addr &= 255;
      }
    }
    for (; dot <= 256; dot += 2) {
      if (done) {
        const steps = (256 - dot >> 1) + 1;
        latch = oam[addr + 4 * (steps - 1) & 255];
        addr = addr + 4 * steps & 255;
        break;
      }
      const s = latch = oam[addr];
      const row = line - s;
      const inRange = row >= 0 && row < height;
      if (!secFull) {
        const step = secIdx & 3;
        sec[secIdx] = s;
        if (step === 0) {
          if (inRange) {
            if (dot === 66) this.sprite0Next = true;
            secIdx++;
            addr++;
          } else {
            addr = addr + 4 & ~3;
          }
        } else if (step < 3) {
          secIdx++;
          addr++;
        } else {
          secIdx++;
          addr = inRange ? addr + 1 : addr + 1 & ~3;
        }
        if (secIdx === 32) {
          secFull = true;
          secIdx = 0;
        }
      } else if (ovfStep === 0) {
        if (inRange) {
          this.spriteOverflowFlag = 1;
          ovfStep = 1;
          addr++;
        } else {
          addr += 5;
        }
      } else if (ovfStep < 3) {
        ovfStep++;
        addr++;
      } else {
        ovfStep = 0;
        addr = inRange ? addr + 1 : addr + 5;
      }
      if (addr > 255) {
        done = true;
        addr &= 255;
      }
    }
    this.sramAddress = addr;
    this.secIdx = secIdx;
    this.secFull = secFull;
    this.evalDone = done;
    this.evalOvfStep = ovfStep;
    this.oamLatch = latch;
  }
  // Sprite evaluation for dots [from, to) (65 <= from < to <= 257). On odd
  // dots the PPU reads OAM[OAMADDR] into a latch; on even dots it
  // processes the byte read.
  _evaluateRange(line, from, to) {
    const oam = this.spriteMem;
    const sec = this.secondaryOAM;
    const height = this.f_spriteSize ? 16 : 8;
    let addr = this.sramAddress;
    let secIdx = this.secIdx;
    let secFull = this.secFull;
    let done = this.evalDone;
    let ovfStep = this.evalOvfStep;
    let latch = this.oamLatch;
    for (let dot = from; dot < to; dot++) {
      if ((dot & 1) === 1) {
        latch = oam[addr];
        continue;
      }
      const s = latch;
      const row = line - s;
      const inRange = row >= 0 && row < height;
      if (done) {
        addr += 4;
      } else if (!secFull) {
        const step = secIdx & 3;
        sec[secIdx] = s;
        if (step === 0) {
          if (inRange) {
            if (dot === 66) this.sprite0Next = true;
            secIdx++;
            addr++;
          } else {
            addr = addr + 4 & ~3;
          }
        } else if (step < 3) {
          secIdx++;
          addr++;
        } else {
          secIdx++;
          addr = inRange ? addr + 1 : addr + 1 & ~3;
        }
        if (secIdx === 32) {
          secFull = true;
          secIdx = 0;
        }
      } else if (ovfStep === 0) {
        if (inRange) {
          this.spriteOverflowFlag = 1;
          ovfStep = 1;
          addr++;
        } else {
          addr += 5;
        }
      } else if (ovfStep < 3) {
        ovfStep++;
        addr++;
      } else {
        ovfStep = 0;
        addr = inRange ? addr + 1 : addr + 5;
      }
      if (addr > 255) {
        done = true;
        addr &= 255;
      }
    }
    this.sramAddress = addr;
    this.secIdx = secIdx;
    this.secFull = secFull;
    this.evalDone = done;
    this.evalOvfStep = ovfStep;
    this.oamLatch = latch;
  }
  // For each visible line, list (in oamLineList[line * 8 + k]) the first 8
  // sprites whose Y coordinate puts them on the line, and count them (up
  // to 8) in oamLineCount. Only redone when OAM changes (oamDirty) or the
  // sprite height does.
  _oamLineCache(height) {
    this.oamDirty = false;
    this.oamCacheHeight = height;
    const count = this.oamLineCount;
    const list = this.oamLineList;
    const oam = this.spriteMem;
    count.fill(0);
    for (let i = 0; i < 64; i++) {
      const y = oam[i << 2];
      let end = y + height;
      if (end > 240) end = 240;
      for (let l = y; l < end; l++) {
        const c = count[l];
        if (c < 8) {
          list[(l << 3) + c] = i;
          count[l] = c + 1;
        }
      }
    }
  }
  // Fetch sprite slot `slot` (0-7) from secondary OAM into the sprite output
  // unit. `line` is the line used for the in-range check; on the pre-render
  // line that's 261 & 255 = 5, which is how stale secondary OAM data can
  // produce sprites on line 0.
  _fetchSprite(slot, line) {
    const base = slot << 2;
    const y = this.secondaryOAM[base];
    const tile = this.secondaryOAM[base + 1];
    const attr = this.secondaryOAM[base + 2];
    const x = this.secondaryOAM[base + 3];
    const height = this.f_spriteSize ? 16 : 8;
    let row = line - y;
    const inRange = row >= 0 && row < height;
    if (!inRange && this._plainLatch) {
      this.sprLo[slot] = 0;
      this.sprHi[slot] = 0;
      this.sprAttr[slot] = attr;
      this.sprLatchX[slot] = x;
      return;
    }
    if (attr & 128) {
      row = height - 1 - row;
    }
    row &= height - 1;
    let addr;
    if (height === 8) {
      addr = this.f_spPatternTable << 12 | tile << 4 | row;
    } else {
      addr = (tile & 1) << 12 | (tile & 254) << 4 | (row & 8) << 1 | row & 7;
    }
    let lo = this.vramMem[addr];
    let hi = this.vramMem[addr + 8];
    this.nes.mmap.latchAccess(addr + 8);
    if (!inRange) {
      lo = 0;
      hi = 0;
    } else if (attr & 64) {
      lo = REVERSE_BITS[lo];
      hi = REVERSE_BITS[hi];
    }
    this.sprLo[slot] = lo;
    this.sprHi[slot] = hi;
    this.sprAttr[slot] = attr;
    this.sprLatchX[slot] = x;
    if ((lo | hi) !== 0) {
      this.sprFetchCount = slot + 1;
    }
  }
  // ==========================================================================
  // OAM corruption
  // ==========================================================================
  //
  // If rendering is turned off in the middle of a visible (or pre-render)
  // line, the sprite logic is interrupted in a state that corrupts OAM once
  // rendering is turned back on: OAM "row" N (8 bytes) is overwritten with
  // row 0, where N is the secondary OAM address at the moment rendering was
  // disabled. See https://www.nesdev.org/wiki/PPU_OAM#Sprite_corruption and
  // the AccuracyCoin "OAM Corruption" test.
  _renderingDisabled() {
    const line = this.line;
    if (!(line < 240 || line === 261)) return;
    const dot = this.dot;
    let row = this.secIdx;
    if (dot >= 65 && dot <= 256) {
      row = row + 3 & 28;
    }
    this.oamCorruptPending = true;
    this.oamCorruptRow = row & 31;
  }
  _performOamCorruption() {
    this.oamCorruptPending = false;
    const base = this.oamCorruptRow << 3;
    for (let i = 0; i < 8; i++) {
      this.spriteMem[base + i] = this.spriteMem[i];
    }
    this.oamDirty = true;
    this.secondaryOAM[this.oamCorruptRow] = this.secondaryOAM[0];
  }
  // ==========================================================================
  // Frame output
  // ==========================================================================
  // Kept for API compatibility; the frame is drawn as the PPU runs.
  startFrame() {
  }
  endFrame() {
    let y;
    let buffer = this.buffer;
    if (this.clipToTvSize) {
      for (y = 8; y < 232; y++) {
        const row = y << 8;
        for (let x = 0; x < 8; x++) {
          buffer[row + x] = 0;
          buffer[row + 248 + x] = 0;
        }
      }
      buffer.fill(0, 0, 8 << 8);
      buffer.fill(0, 232 << 8, 240 << 8);
    } else if (this.f_bgClipping === 0 || this.f_spClipping === 0) {
      for (y = 0; y < 240; y++) {
        const row = y << 8;
        for (let x = 0; x < 8; x++) buffer[row + x] = 0;
      }
    }
    this.nes.ui.writeFrame(buffer);
  }
  // Used by the Zapper: is the pixel at (x, y) bright white?
  isPixelWhite(x, y) {
    this.catchUp();
    return this.buffer[(y << 8) + x] === 16777215;
  }
  toJSON() {
    this.nes.cpu.flushPpuCycles();
    this.catchUp();
    this._materializeSprites();
    let state = toJSON(this);
    state.vramMirrorTable = this.vramMirrorTable;
    return state;
  }
  fromJSON(state) {
    fromJSON(this, state);
    if (state.vramMirrorTable) {
      this.vramMirrorTable.set(state.vramMirrorTable);
    }
    this.dotTarget = 0;
    this.dotsRun = 0;
    this.nextEventDot = 0;
    this.oamDirty = true;
    const cpu = this.nes.cpu;
    cpu.ppuCycles = cpu.cycles;
    cpu.nextEvent = 0;
    for (let i = 0; i < 8192; i++) {
      this.patternWrite(i, this.vramMem[i]);
    }
    if (this.f_dispType === 0) {
      this.palTable.setEmphasis(this.f_color);
    }
    this.updatePalettes();
  }
};
// ==========================================================================
// Save states
// ==========================================================================
__publicField(PPU, "JSON_PROPERTIES", [
  "vramMem",
  "spriteMem",
  "secondaryOAM",
  "vramAddress",
  "vramTmpAddress",
  "fineX",
  "firstWrite",
  "vramBufferedReadValue",
  "sramAddress",
  "openBusLatch",
  "openBusDecayFrames",
  "currentMirroring",
  "ntable1",
  "vblankFlag",
  "sprite0HitFlag",
  "spriteOverflowFlag",
  "nmiOutput",
  "nmiAtPoll",
  "nmiSuppressed",
  "line",
  "dot",
  "scanline",
  "oddFrame",
  "renderingOn",
  "maskDelay",
  "bgShiftLo",
  "bgShiftHi",
  "attrShiftLo",
  "attrShiftHi",
  "attrLatchLo",
  "attrLatchHi",
  "ntByte",
  "atBits",
  "ptLo",
  "ptHi",
  "secIdx",
  "secFull",
  "oamLatch",
  "evalDone",
  "evalOvfStep",
  "sprite0Next",
  "sprite0Line",
  "oamCorruptPending",
  "oamCorruptRow",
  "sprCount",
  "sprLo",
  "sprHi",
  "sprAttr",
  "sprX",
  "sprLatchX",
  "sprFetchCount",
  "spriteSkipGlitch",
  // Control/mask register fields
  "f_nmiOnVblank",
  "f_spriteSize",
  "f_bgPatternTable",
  "f_spPatternTable",
  "f_addrInc",
  "f_nTblAddress",
  "f_color",
  "f_spVisibility",
  "f_bgVisibility",
  "f_spClipping",
  "f_bgClipping",
  "f_dispType"
]);
var SEC_IDX_STEPS = new Uint8Array(65);
for (let n = 1; n <= 64; n++) {
  const phase = n - 1 & 7;
  SEC_IDX_STEPS[n] = SEC_IDX_STEPS[n - 1] + (phase <= 2 || phase === 7 ? 1 : 0);
}
var SPREAD = new Int32Array(256);
for (let b = 0; b < 256; b++) {
  let spread = 0;
  for (let k = 0; k < 8; k++) {
    if (b & 128 >> k) spread |= 1 << 28 - 4 * k;
  }
  SPREAD[b] = spread;
}
var REVERSE_BITS = new Uint8Array(256);
for (let i = 0; i < 256; i++) {
  let r = 0;
  for (let b = 0; b < 8; b++) {
    if (i & 1 << b) r |= 128 >> b;
  }
  REVERSE_BITS[i] = r;
}
var ppu_default = PPU;

// ../../../tmp/cores/jsnes/src/papu/channel-dm.js
var ChannelDM = class {
  constructor(papu) {
    this.papu = papu;
    this.isEnabled = false;
    this.irqEnabled = false;
    this.loop = false;
    this.period = 428;
    this.irqFlag = false;
    this.timer = 428;
    this.outputLevel = 0;
    this.sample = 0;
    this.shiftRegister = 0;
    this.bitsRemaining = 8;
    this.silence = true;
    this.sampleAddress = 49152;
    this.sampleLength = 1;
    this.currentAddress = 49152;
    this.bytesRemaining = 0;
    this.buffer = 0;
    this.bufferEmpty = true;
    this.startDelay = 0;
    this.disableDelay = 0;
    this.lastFetchCycle = -100;
  }
  // Count down the delayed effects of $4015 writes. Called by the APU
  // once per CPU cycle while either is active. (The DMC timer itself is
  // clocked in PAPU.clockCycle().)
  clockDelays() {
    if (this.disableDelay !== 0 && --this.disableDelay === 0) {
      this.bytesRemaining = 0;
      this.papu.nes.cpu.stopDmcDma();
    }
    if (this.startDelay !== 0 && --this.startDelay === 0) {
      this._requestDma();
    }
  }
  // One output unit step (each time the timer expires).
  _clockOutput() {
    if (!this.silence) {
      if ((this.shiftRegister & 1) !== 0) {
        if (this.outputLevel <= 125) this.outputLevel += 2;
      } else {
        if (this.outputLevel >= 2) this.outputLevel -= 2;
      }
      this._updateSample();
    }
    this.shiftRegister >>= 1;
    if (--this.bitsRemaining === 0) {
      this.bitsRemaining = 8;
      if (this.bufferEmpty) {
        this.silence = true;
      } else {
        this.silence = false;
        this.shiftRegister = this.buffer;
        this.bufferEmpty = true;
        this._requestDma();
      }
    }
  }
  // Run the timer for `even` APU (even CPU) cycles while the DMC is idle:
  // silent, with an empty sample buffer. Then each output unit step just
  // shifts the (unused) shift register, and each new output cycle stays
  // silent and requests nothing. (The timer and periods are always even.)
  idleTimer(even) {
    const first = this.timer >> 1;
    if (even < first) {
      this.timer -= 2 * even;
      return;
    }
    const half = this.period >> 1;
    const after = even - first;
    const steps = 1 + Math.floor(after / half);
    this.timer = this.period - 2 * (after % half);
    this.shiftRegister = steps >= 8 ? 0 : this.shiftRegister >> steps;
    this.bitsRemaining = ((this.bitsRemaining - 1 - steps) % 8 + 8) % 8 + 1;
  }
  _updateSample() {
    this.papu._flushAudio();
    this.sample = this.outputLevel;
  }
  _requestDma() {
    if (!this.bufferEmpty || this.startDelay !== 0) return;
    const cpu = this.papu.nes.cpu;
    if (this.bytesRemaining > 0) {
      cpu.startDmcDma();
    } else if (cpu.cycles - this.lastFetchCycle <= 2) {
      cpu.startAbortedDmcDma();
    }
  }
  // Called by the CPU's DMA unit with the byte it read from currentAddress.
  dmaComplete(value) {
    const papu = this.papu;
    const cpu = papu.nes.cpu;
    this.lastFetchCycle = cpu.cycles;
    if (this.bytesRemaining === 0) return;
    papu.catchUp(cpu.cycles);
    this._fillBuffer(value);
    papu._scheduleNextEvent();
    cpu.nextEvent = 0;
  }
  _fillBuffer(value) {
    this.buffer = value;
    this.bufferEmpty = false;
    this.currentAddress = this.currentAddress === 65535 ? 32768 : this.currentAddress + 1;
    this.bytesRemaining--;
    if (this.bytesRemaining === 0) {
      if (this.loop) {
        this._restart();
      } else if (this.irqEnabled) {
        this._setIrq(true);
      }
    }
  }
  _restart() {
    this.currentAddress = this.sampleAddress;
    this.bytesRemaining = this.sampleLength;
  }
  _setIrq(active) {
    this.irqFlag = active;
    this.papu.nes.cpu.setIrqSource(IRQ_SOURCE_DMC, active);
  }
  writeReg(address, value) {
    if (address === 16400) {
      this.irqEnabled = (value & 128) !== 0;
      this.loop = (value & 64) !== 0;
      if (!this.irqEnabled) {
        this._setIrq(false);
      }
      this.period = this.papu.getDmcFrequency(value & 15) >> 3;
    } else if (address === 16401) {
      this.outputLevel = value & 127;
      this._updateSample();
    } else if (address === 16402) {
      this.sampleAddress = 49152 | value << 6;
    } else if (address === 16403) {
      this.sampleLength = value << 4 | 1;
    } else if (address === 16405) {
      this._setIrq(false);
      const put = this.papu._isPutCycle();
      if ((value & 16) === 0) {
        if (this.disableDelay === 0) {
          this.disableDelay = put ? 2 : 3;
        }
      } else {
        this.disableDelay = 0;
        if (this.bytesRemaining === 0) {
          this._restart();
          this.startDelay = put ? 2 : 3;
        }
      }
    }
  }
  setEnabled(value) {
    this.isEnabled = value;
  }
  getLengthStatus() {
    return this.bytesRemaining > 0 ? 1 : 0;
  }
  getIrqStatus() {
    return this.irqFlag ? 1 : 0;
  }
  toJSON() {
    return toJSON(this);
  }
  fromJSON(s) {
    fromJSON(this, s);
  }
};
__publicField(ChannelDM, "JSON_PROPERTIES", [
  "isEnabled",
  "irqEnabled",
  "loop",
  "irqFlag",
  "period",
  "timer",
  "outputLevel",
  "sample",
  "sampleAddress",
  "sampleLength",
  "currentAddress",
  "bytesRemaining",
  "buffer",
  "bufferEmpty",
  "shiftRegister",
  "bitsRemaining",
  "silence",
  "startDelay",
  "disableDelay",
  "lastFetchCycle"
]);
var channel_dm_default = ChannelDM;

// ../../../tmp/cores/jsnes/src/papu/channel-noise.js
var ChannelNoise = class {
  constructor(papu) {
    this.papu = papu;
    this.progTimerCount = 0;
    this.progTimerMax = 0;
    this.isEnabled = false;
    this.lengthCounter = 0;
    this.lengthCounterEnable = false;
    this.envDecayDisable = false;
    this.envDecayLoopEnable = false;
    this.envReset = false;
    this.shiftNow = false;
    this.envDecayRate = 0;
    this.envDecayCounter = 0;
    this.envVolume = 0;
    this.masterVolume = 0;
    this.shiftReg = 1;
    this.randomBit = 0;
    this.randomMode = 0;
    this.sampleValue = 0;
    this.tmp = 0;
    this.accValue = 0;
    this.accCount = 1;
    this.silentCycles = 0;
  }
  clockLengthCounter() {
    if (this.lengthCounterEnable && this.lengthCounter > 0) {
      this.lengthCounter--;
      if (this.lengthCounter === 0) {
        this.updateSampleValue();
      }
    }
  }
  clockEnvDecay() {
    if (this.envReset) {
      this.envReset = false;
      this.envDecayCounter = this.envDecayRate + 1;
      this.envVolume = 15;
    } else if (--this.envDecayCounter <= 0) {
      this.envDecayCounter = this.envDecayRate + 1;
      if (this.envVolume > 0) {
        this.envVolume--;
      } else {
        this.envVolume = this.envDecayLoopEnable ? 15 : 0;
      }
    }
    if (this.envDecayDisable) {
      this.masterVolume = this.envDecayRate;
    } else {
      this.masterVolume = this.envVolume;
    }
    this.updateSampleValue();
  }
  updateSampleValue() {
    if (this.isEnabled && this.lengthCounter > 0) {
      this.sampleValue = this.randomBit * this.masterVolume;
    }
  }
  writeReg(address, value) {
    if (address === 16396) {
      this.envDecayDisable = (value & 16) !== 0;
      this.envDecayRate = value & 15;
      this.envDecayLoopEnable = (value & 32) !== 0;
      this.lengthCounterEnable = (value & 32) === 0;
      if (this.envDecayDisable) {
        this.masterVolume = this.envDecayRate;
      } else {
        this.masterVolume = this.envVolume;
      }
    } else if (address === 16398) {
      this.progTimerMax = this.papu.getNoiseWaveLength(value & 15);
      this.randomMode = value >> 7;
    } else if (address === 16399) {
      if (this.isEnabled) {
        this.lengthCounter = this.papu.getLengthMax(value & 248);
      }
      this.envReset = true;
    }
  }
  setEnabled(value) {
    this.isEnabled = value;
    if (!value) {
      this.lengthCounter = 0;
    }
    this.updateSampleValue();
  }
  getLengthStatus() {
    return this.lengthCounter === 0 || !this.isEnabled ? 0 : 1;
  }
  toJSON() {
    return toJSON(this);
  }
  fromJSON(s) {
    fromJSON(this, s);
  }
};
__publicField(ChannelNoise, "JSON_PROPERTIES", [
  "isEnabled",
  "envDecayDisable",
  "envDecayLoopEnable",
  "lengthCounterEnable",
  "envReset",
  "shiftNow",
  "lengthCounter",
  "progTimerCount",
  "progTimerMax",
  "envDecayRate",
  "envDecayCounter",
  "envVolume",
  "masterVolume",
  "shiftReg",
  "randomBit",
  "randomMode",
  "sampleValue",
  "accValue",
  "accCount",
  "tmp"
]);
var channel_noise_default = ChannelNoise;

// ../../../tmp/cores/jsnes/src/papu/channel-square.js
var ChannelSquare = class {
  constructor(papu, square1) {
    this.papu = papu;
    this.dutyLookup = [
      0,
      1,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      1,
      1,
      0,
      0,
      0,
      0,
      0,
      0,
      1,
      1,
      1,
      1,
      0,
      0,
      0,
      1,
      0,
      0,
      1,
      1,
      1,
      1,
      1
    ];
    this.impLookup = [
      1,
      -1,
      0,
      0,
      0,
      0,
      0,
      0,
      1,
      0,
      -1,
      0,
      0,
      0,
      0,
      0,
      1,
      0,
      0,
      0,
      -1,
      0,
      0,
      0,
      -1,
      0,
      1,
      0,
      0,
      0,
      0,
      0
    ];
    this.sqr1 = square1;
    this.progTimerCount = 0;
    this.progTimerMax = 0;
    this.lengthCounter = 0;
    this.squareCounter = 0;
    this.sweepCounter = 0;
    this.sweepCounterMax = 0;
    this.sweepMode = 0;
    this.sweepShiftAmount = 0;
    this.envDecayRate = 0;
    this.envDecayCounter = 0;
    this.envVolume = 0;
    this.masterVolume = 0;
    this.dutyMode = 0;
    this.vol = 0;
    this.isEnabled = false;
    this.lengthCounterEnable = false;
    this.sweepActive = false;
    this.sweepCarry = false;
    this.envDecayDisable = false;
    this.envDecayLoopEnable = false;
    this.envReset = false;
    this.updateSweepPeriod = false;
    this.sweepResult = 0;
    this.sampleValue = 0;
    this.silentCycles = 0;
  }
  clockLengthCounter() {
    if (this.lengthCounterEnable && this.lengthCounter > 0) {
      this.lengthCounter--;
      if (this.lengthCounter === 0) {
        this.updateSampleValue();
      }
    }
  }
  clockEnvDecay() {
    if (this.envReset) {
      this.envReset = false;
      this.envDecayCounter = this.envDecayRate + 1;
      this.envVolume = 15;
    } else if (--this.envDecayCounter <= 0) {
      this.envDecayCounter = this.envDecayRate + 1;
      if (this.envVolume > 0) {
        this.envVolume--;
      } else {
        this.envVolume = this.envDecayLoopEnable ? 15 : 0;
      }
    }
    if (this.envDecayDisable) {
      this.masterVolume = this.envDecayRate;
    } else {
      this.masterVolume = this.envVolume;
    }
    this.updateSampleValue();
  }
  clockSweep() {
    if (--this.sweepCounter <= 0) {
      this.sweepCounter = this.sweepCounterMax + 1;
      if (this.sweepActive && this.sweepShiftAmount > 0 && this.progTimerMax > 7) {
        this.sweepCarry = false;
        if (this.sweepMode === 0) {
          this.progTimerMax += this.progTimerMax >> this.sweepShiftAmount;
          if (this.progTimerMax > 2047) {
            this.progTimerMax = 4095;
            this.sweepCarry = true;
          }
        } else {
          this.progTimerMax = this.progTimerMax - ((this.progTimerMax >> this.sweepShiftAmount) + (this.sqr1 ? 1 : 0));
        }
      }
    }
    if (this.updateSweepPeriod) {
      this.updateSweepPeriod = false;
      this.sweepCounter = this.sweepCounterMax + 1;
    }
  }
  updateSampleValue() {
    if (this.isEnabled && this.lengthCounter > 0 && this.progTimerMax > 7) {
      if (this.sweepMode === 0 && this.progTimerMax + (this.progTimerMax >> this.sweepShiftAmount) > 2047) {
        this.sampleValue = 0;
      } else {
        this.sampleValue = this.masterVolume * this.dutyLookup[(this.dutyMode << 3) + this.squareCounter];
      }
    } else {
      this.sampleValue = 0;
    }
  }
  writeReg(address, value) {
    let addrAdd = this.sqr1 ? 0 : 4;
    if (address === 16384 + addrAdd) {
      this.envDecayDisable = (value & 16) !== 0;
      this.envDecayRate = value & 15;
      this.envDecayLoopEnable = (value & 32) !== 0;
      this.dutyMode = value >> 6 & 3;
      this.lengthCounterEnable = (value & 32) === 0;
      if (this.envDecayDisable) {
        this.masterVolume = this.envDecayRate;
      } else {
        this.masterVolume = this.envVolume;
      }
      this.updateSampleValue();
    } else if (address === 16385 + addrAdd) {
      this.sweepActive = (value & 128) !== 0;
      this.sweepCounterMax = value >> 4 & 7;
      this.sweepMode = value >> 3 & 1;
      this.sweepShiftAmount = value & 7;
      this.updateSweepPeriod = true;
    } else if (address === 16386 + addrAdd) {
      this.progTimerMax &= 1792;
      this.progTimerMax |= value;
    } else if (address === 16387 + addrAdd) {
      this.progTimerMax &= 255;
      this.progTimerMax |= (value & 7) << 8;
      if (this.isEnabled) {
        this.lengthCounter = this.papu.getLengthMax(value & 248);
      }
      this.envReset = true;
    }
  }
  setEnabled(value) {
    this.isEnabled = value;
    if (!value) {
      this.lengthCounter = 0;
    }
    this.updateSampleValue();
  }
  getLengthStatus() {
    return this.lengthCounter === 0 || !this.isEnabled ? 0 : 1;
  }
  toJSON() {
    return toJSON(this);
  }
  fromJSON(s) {
    fromJSON(this, s);
  }
};
__publicField(ChannelSquare, "JSON_PROPERTIES", [
  "isEnabled",
  "lengthCounterEnable",
  "sweepActive",
  "envDecayDisable",
  "envDecayLoopEnable",
  "envReset",
  "sweepCarry",
  "updateSweepPeriod",
  "progTimerCount",
  "progTimerMax",
  "lengthCounter",
  "squareCounter",
  "sweepCounter",
  "sweepCounterMax",
  "sweepMode",
  "sweepShiftAmount",
  "envDecayRate",
  "envDecayCounter",
  "envVolume",
  "masterVolume",
  "dutyMode",
  "sweepResult",
  "sampleValue",
  "vol"
]);
var channel_square_default = ChannelSquare;

// ../../../tmp/cores/jsnes/src/papu/channel-triangle.js
var ChannelTriangle = class {
  constructor(papu) {
    this.papu = papu;
    this.progTimerCount = 0;
    this.progTimerMax = 0;
    this.triangleCounter = 0;
    this.isEnabled = false;
    this.sampleCondition = false;
    this.lengthCounter = 0;
    this.lengthCounterEnable = false;
    this.linearCounter = 0;
    this.lcLoadValue = 0;
    this.lcHalt = true;
    this.lcControl = false;
    this.tmp = 0;
    this.sampleValue = 15;
  }
  clockLengthCounter() {
    if (this.lengthCounterEnable && this.lengthCounter > 0) {
      this.lengthCounter--;
      if (this.lengthCounter === 0) {
        this.updateSampleCondition();
      }
    }
  }
  clockLinearCounter() {
    if (this.lcHalt) {
      this.linearCounter = this.lcLoadValue;
      this.updateSampleCondition();
    } else if (this.linearCounter > 0) {
      this.linearCounter--;
      this.updateSampleCondition();
    }
    if (!this.lcControl) {
      this.lcHalt = false;
    }
  }
  getLengthStatus() {
    return this.lengthCounter === 0 || !this.isEnabled ? 0 : 1;
  }
  // eslint-disable-next-line no-unused-vars
  readReg(address) {
    return 0;
  }
  writeReg(address, value) {
    if (address === 16392) {
      this.lcControl = (value & 128) !== 0;
      this.lcLoadValue = value & 127;
      this.lengthCounterEnable = !this.lcControl;
    } else if (address === 16394) {
      this.progTimerMax &= 1792;
      this.progTimerMax |= value;
    } else if (address === 16395) {
      this.progTimerMax &= 255;
      this.progTimerMax |= (value & 7) << 8;
      if (this.isEnabled) {
        this.lengthCounter = this.papu.getLengthMax(value & 248);
      }
      this.lcHalt = true;
    }
    this.updateSampleCondition();
  }
  clockProgrammableTimer(nCycles) {
    if (this.progTimerMax > 0) {
      this.progTimerCount += nCycles;
      while (this.progTimerMax > 0 && this.progTimerCount >= this.progTimerMax) {
        this.progTimerCount -= this.progTimerMax;
        if (this.isEnabled && this.lengthCounter > 0 && this.linearCounter > 0) {
          this.clockTriangleGenerator();
        }
      }
    }
  }
  clockTriangleGenerator() {
    this.triangleCounter++;
    this.triangleCounter &= 31;
  }
  setEnabled(value) {
    this.isEnabled = value;
    if (!value) {
      this.lengthCounter = 0;
    }
    this.updateSampleCondition();
  }
  updateSampleCondition() {
    this.sampleCondition = this.isEnabled && this.progTimerMax > 7 && this.linearCounter > 0 && this.lengthCounter > 0;
  }
  toJSON() {
    return toJSON(this);
  }
  fromJSON(s) {
    fromJSON(this, s);
  }
};
__publicField(ChannelTriangle, "JSON_PROPERTIES", [
  "isEnabled",
  "sampleCondition",
  "lengthCounterEnable",
  "lcHalt",
  "lcControl",
  "progTimerCount",
  "progTimerMax",
  "triangleCounter",
  "lengthCounter",
  "linearCounter",
  "lcLoadValue",
  "sampleValue",
  "tmp"
]);
var channel_triangle_default = ChannelTriangle;

// ../../../tmp/cores/jsnes/src/papu/index.js
var CPU_FREQ_NTSC = 17897725e-1;
var FRAME_STEPS_4 = [7457, 14913, 22371, 29828, 29829];
var FRAME_STEPS_5 = [7457, 14913, 22371, 29829, 37281];
var FRAME_PERIOD_4 = 29830;
var FRAME_PERIOD_5 = 37282;
function noiseStep(state, mode) {
  const feedback = (state >> 14 ^ state >> (mode === 0 ? 13 : 8)) & 1;
  return state << 1 & 32767 | feedback;
}
var NOISE_TABLES = [null, null];
function noiseTables(mode) {
  let tables = NOISE_TABLES[mode];
  if (tables === null) {
    const next8 = new Uint16Array(32768);
    const ones8 = new Uint8Array(32768);
    for (let s = 0; s < 32768; s++) {
      let t = s;
      let ones = 0;
      for (let i = 0; i < 8; i++) {
        t = noiseStep(t, mode);
        ones += t & 1 ^ 1;
      }
      next8[s] = t;
      ones8[s] = ones;
    }
    tables = NOISE_TABLES[mode] = { next8, ones8 };
  }
  return tables;
}
var PAPU = class {
  constructor(nes) {
    this.nes = nes;
    this.lastCycle = 0;
    this.nextEventCycle = 0;
    this.square1 = new channel_square_default(this, true);
    this.square2 = new channel_square_default(this, false);
    this.triangle = new channel_triangle_default(this);
    this.noise = new channel_noise_default(this);
    this.dmc = new channel_dm_default(this);
    this.startedPlaying = false;
    this.recordOutput = false;
    this.triValue = 0;
    this.prevSampleL = 0;
    this.prevSampleR = 0;
    this.smpAccumL = 0;
    this.smpAccumR = 0;
    this.dacRange = 0;
    this.dcValue = 0;
    this.masterVolume = 256;
    this.panning = [80, 170, 100, 150, 128];
    this.setPanning(this.panning);
    this.initLengthLookup();
    this.initDmcFrequencyLookup();
    this.initNoiseWavelengthLookup();
    this.initDACtables();
    for (let i = 0; i < 20; i++) {
      if (i === 16) {
        this.writeReg(16400, 16);
      } else {
        this.writeReg(16384 + i, 0);
      }
    }
    this.sampleRate = this.nes.opts.sampleRate;
    this.emulateSound = this.nes.opts.emulateSound !== false;
    this.sampleTimerMax = Math.floor(
      1024 * CPU_FREQ_NTSC / this.sampleRate
    );
    this.sampleTimer = 0;
    this.updateChannelEnable(0);
    this.frameCycleCounter = 0;
    this.lastCycle = 0;
    this.frameStep = 0;
    this.countSequence = 0;
    this.sampleCount = 0;
    this.frameIrqEnabled = false;
    this.frameIrqActive = false;
    this.frameIrqClearPending = false;
    this.frameIrqClearDelay = 0;
    this.nextFrameEvent = FRAME_STEPS_4[0];
    this.pendingAudioCycles = 0;
    this.accCount = 0;
    this.smpSquare1 = 0;
    this.smpSquare2 = 0;
    this.smpTriangle = 0;
    this.smpDmc = 0;
    this.channelEnableValue = 255;
    this.maxSample = -5e5;
    this.minSample = 5e5;
    this._scheduleNextEvent();
  }
  // Read $4015 (APU status). Called by the CPU's bus.
  readReg(address) {
    this.catchUp(this.nes.cpu.cycles);
    const value = this._readStatus(address);
    this._scheduleNextEvent();
    return value;
  }
  // Write an APU register ($4000-$4017). Called by the CPU's bus.
  writeReg(address, value) {
    this.catchUp(this.nes.cpu.cycles);
    this._writeRegister(address, value);
    this._scheduleNextEvent();
  }
  // eslint-disable-next-line no-unused-vars
  _readStatus(address) {
    let tmp = 0;
    tmp |= this.square1.getLengthStatus();
    tmp |= this.square2.getLengthStatus() << 1;
    tmp |= this.triangle.getLengthStatus() << 2;
    tmp |= this.noise.getLengthStatus() << 3;
    tmp |= this.dmc.getLengthStatus() << 4;
    tmp |= this.nes.cpu.dataBus & 32;
    tmp |= (this.frameIrqActive ? 1 : 0) << 6;
    tmp |= this.dmc.getIrqStatus() << 7;
    if (this.frameIrqActive) {
      this.frameIrqClearPending = true;
      this.frameIrqClearDelay = this._isPutCycle() ? 1 : 2;
    }
    return tmp & 255;
  }
  _writeRegister(address, value) {
    this._flushAudio();
    if (address >= 16384 && address < 16388) {
      this.square1.writeReg(address, value);
    } else if (address >= 16388 && address < 16392) {
      this.square2.writeReg(address, value);
    } else if (address >= 16392 && address < 16396) {
      this.triangle.writeReg(address, value);
    } else if (address >= 16396 && address <= 16399) {
      this.noise.writeReg(address, value);
    } else if (address === 16400) {
      this.dmc.writeReg(address, value);
    } else if (address === 16401) {
      this.dmc.writeReg(address, value);
    } else if (address === 16402) {
      this.dmc.writeReg(address, value);
    } else if (address === 16403) {
      this.dmc.writeReg(address, value);
    } else if (address === 16405) {
      this.updateChannelEnable(value);
      this.dmc.writeReg(address, value);
    } else if (address === 16407) {
      this.countSequence = value >> 7 & 1;
      this.frameCycleCounter = this._isPutCycle() ? -3 : -4;
      this.frameStep = 0;
      this._updateNextFrameEvent();
      if (value & 64) {
        this.frameIrqEnabled = false;
        this.frameIrqClearPending = false;
        this._setFrameIrq(false);
      } else {
        this.frameIrqEnabled = true;
        this._setFrameIrq(this.frameIrqActive);
      }
      if (this.countSequence === 1) {
        this.clockQuarterFrame();
        this.clockHalfFrame();
      }
    }
  }
  // Updates channel enable status.
  // This is done on writes to the
  // channel enable register (0x4015),
  // and when the user enables/disables channels
  // in the GUI.
  updateChannelEnable(value) {
    this.channelEnableValue = value & 65535;
    this.square1.setEnabled((value & 1) !== 0);
    this.square2.setEnabled((value & 2) !== 0);
    this.triangle.setEnabled((value & 4) !== 0);
    this.noise.setEnabled((value & 8) !== 0);
    this.dmc.setEnabled((value & 16) !== 0);
  }
  // Clock the APU by one CPU cycle. Called by the CPU at the end of every
  // CPU cycle (after that cycle's bus access).
  //
  // Everything that the CPU can observe (the frame counter, length counter
  // status, IRQ flags and DMC DMA requests) is updated exactly, every cycle.
  // The parts that only affect the audio output (square/triangle/noise
  // timers and the output mixer) are batched up and run every few cycles
  // by _flushAudio() for speed.
  // --- Catch-up ---
  //
  // Like the PPU (see PPU.catchUp()), the APU isn't clocked every CPU cycle.
  // Between "events" (a frame counter step, the DMC timer expiring, an
  // audio sample being due, the short delays after a $4015/$4017 access),
  // all it does is count, so it can be advanced in bulk. The CPU calls
  // catchUp() on the cycle of the next event, and before any access to the
  // APU's registers.
  // Clock the APU up to and including CPU cycle `cycle`.
  catchUp(cycle) {
    while (this.lastCycle < cycle) {
      let next = this.nextEventCycle;
      if (next <= this.lastCycle) next = this.lastCycle + 1;
      if (next > cycle) {
        this._advance(cycle - this.lastCycle);
        this.lastCycle = cycle;
        return;
      }
      if (next - 1 > this.lastCycle) {
        this._advance(next - 1 - this.lastCycle);
        this.lastCycle = next - 1;
      }
      this.clockCycle(next);
      this.lastCycle = next;
      this._scheduleNextEvent();
    }
  }
  // Advance by n cycles, none of which is an event cycle, so only the
  // counters move.
  _advance(n) {
    if (this.emulateSound) this.pendingAudioCycles += n;
    this.frameCycleCounter += n;
    const a = this.lastCycle;
    const dmc = this.dmc;
    const even = (a + n >> 1) - (a >> 1);
    const timer = dmc.timer - 2 * even;
    if (timer > 0) {
      dmc.timer = timer;
    } else {
      dmc.idleTimer(even);
    }
  }
  // Work out the next cycle (after lastCycle) on which clockCycle() has
  // more to do than count.
  _scheduleNextEvent() {
    const last = this.lastCycle;
    const dmc = this.dmc;
    if ((this.frameIrqClearDelay | dmc.disableDelay | dmc.startDelay) !== 0) {
      this.nextEventCycle = last + 1;
      return;
    }
    let next = last + (this.nextFrameEvent - this.frameCycleCounter);
    if (!(dmc.silence && dmc.bufferEmpty)) {
      let even = last + 1;
      if (even & 1) even++;
      const steps = dmc.timer + 1 >> 1;
      const d = steps > 1 ? even + 2 * (steps - 1) : even;
      if (d < next) next = d;
    }
    this.nextEventCycle = next > last ? next : last + 1;
  }
  // Clock the APU by one CPU cycle (an event cycle; see catchUp()).
  clockCycle(cycle) {
    if (this.emulateSound) this.pendingAudioCycles++;
    const dmc = this.dmc;
    if ((this.frameIrqClearDelay | dmc.disableDelay | dmc.startDelay) !== 0) {
      this._clockDelays();
    }
    if (++this.frameCycleCounter >= this.nextFrameEvent) {
      this._advanceFrameSteps();
    }
    if ((cycle & 1) === 0) {
      dmc.timer -= 2;
      if (dmc.timer <= 0) {
        dmc.timer = dmc.period;
        dmc._clockOutput();
      }
    }
  }
  _clockDelays() {
    if (this.frameIrqClearDelay !== 0 && --this.frameIrqClearDelay === 0) {
      if (this.frameIrqClearPending) {
        this.frameIrqClearPending = false;
        this._setFrameIrq(false);
      }
    }
    this.dmc.clockDelays();
  }
  // Run the audio-only parts of the APU for the cycles accumulated since
  // the last flush. Called before anything that changes channel state
  // (register writes, frame counter clocks) so those take effect at
  // (nearly) the right time in the audio output.
  _flushAudio() {
    let nCycles = this.pendingAudioCycles;
    this.pendingAudioCycles = 0;
    while (nCycles > 0) {
      let n = this._cyclesToNextSample();
      if (nCycles < n) n = nCycles;
      this._clockChannels(n);
      nCycles -= n;
    }
    this._runSilentChannels();
  }
  // Catch up the channels that are being run lazily while silent.
  _runSilentChannels() {
    if (this.square1.silentCycles !== 0) this._runSilentSquare(this.square1);
    if (this.square2.silentCycles !== 0) this._runSilentSquare(this.square2);
    if (this.noise.silentCycles !== 0) this._runSilentNoise();
  }
  // Produce all the audio output samples due by the current CPU cycle.
  // Called at the end of each frame, so that a frame's samples are all
  // delivered by the time nes.frame() returns. Cycles after the last
  // sample stay pending: the triangle channel's output is interpolated at
  // the end of each batch of cycles (see accSample()), so splitting a
  // sample's cycles into two batches would change it slightly.
  flushAudioOutput() {
    if (!this.emulateSound) return;
    this.catchUp(this.nes.cpu.cycles);
    let n;
    while (this.pendingAudioCycles >= (n = this._cyclesToNextSample())) {
      this.pendingAudioCycles -= n;
      this._clockChannels(n);
    }
    this._scheduleNextEvent();
    this.nes.cpu.nextEvent = 0;
  }
  // CPU cycles until the next output sample is produced (at least 1).
  _cyclesToNextSample() {
    const n = (this.sampleTimerMax - this.sampleTimer >> 10) + 1;
    return n < 1 ? 1 : n;
  }
  // Clocks the square, triangle and noise channel timers and the audio
  // sample accumulator by nCycles CPU cycles.
  _clockChannels(nCycles) {
    let triangle = this.triangle;
    let square1 = this.square1;
    let square2 = this.square2;
    let noise = this.noise;
    if (triangle.progTimerMax > 0) {
      let count = triangle.progTimerCount - nCycles;
      if (count <= 0) {
        const period = triangle.progTimerMax + 1;
        const steps = Math.floor(-count / period) + 1;
        count += steps * period;
        if (triangle.linearCounter > 0 && triangle.lengthCounter > 0) {
          const counter = triangle.triangleCounter + steps & 31;
          triangle.triangleCounter = counter;
          if (triangle.isEnabled) {
            triangle.sampleValue = (counter >= 16 ? counter & 15 : 15 - (counter & 15)) << 4;
          }
        }
      }
      triangle.progTimerCount = count;
    }
    this.smpSquare1 += this._clockSquare(square1, nCycles);
    this.smpSquare2 += this._clockSquare(square2, nCycles);
    this._clockNoise(noise, nCycles);
    this.accSample(nCycles);
    this.sampleTimer += nCycles << 10;
    if (this.sampleTimer >= this.sampleTimerMax) {
      this.sample();
      this.sampleTimer -= this.sampleTimerMax;
    }
  }
  // Run a square channel's timer for nCycles CPU cycles. Returns the sum of
  // its output over those cycles.
  _clockSquare(square, nCycles) {
    if (!(square.isEnabled && square.lengthCounter > 0 && square.progTimerMax > 7)) {
      square.silentCycles += nCycles;
      return 0;
    }
    const period = square.progTimerMax + 1 << 1;
    let count = square.progTimerCount;
    if (count < 0) count = 0;
    let remaining = nCycles;
    let sum = 0;
    while (count <= remaining) {
      sum += square.sampleValue * count;
      remaining -= count;
      count = period;
      square.squareCounter = square.squareCounter + 1 & 7;
      square.updateSampleValue();
    }
    square.progTimerCount = count - remaining;
    return sum + square.sampleValue * remaining;
  }
  // Catch up a square channel's cycles postponed by _clockSquare().
  _runSilentSquare(square) {
    const remaining = square.silentCycles;
    square.silentCycles = 0;
    const period = square.progTimerMax + 1 << 1;
    let count = square.progTimerCount;
    if (count < 0) count = 0;
    if (count > remaining) {
      square.progTimerCount = count - remaining;
    } else {
      let rest = remaining - count;
      let steps = 1;
      if (rest < 4 * period) {
        while (rest >= period) {
          rest -= period;
          steps++;
        }
      } else {
        steps += Math.floor(rest / period);
        rest %= period;
      }
      square.squareCounter = square.squareCounter + steps & 7;
      square.progTimerCount = period - rest;
      square.sampleValue = 0;
    }
  }
  // Run the noise channel's timer for nCycles CPU cycles, accumulating its
  // output into noise.accValue/accCount. The output changes on the cycle
  // the timer reaches 0, and that cycle already counts with the new value.
  _clockNoise(noise, nCycles) {
    noise.accCount += nCycles;
    if (noise.sampleValue === 0 && !(noise.isEnabled && noise.lengthCounter > 0 && noise.masterVolume > 0)) {
      noise.silentCycles += nCycles;
      return;
    }
    if (noise.silentCycles !== 0) this._runSilentNoise();
    this._runNoise(noise, nCycles);
  }
  // Catch up the noise channel's cycles postponed by _clockNoise().
  _runSilentNoise() {
    const noise = this.noise;
    const n = noise.silentCycles;
    noise.silentCycles = 0;
    this._runNoise(noise, n);
  }
  _runNoise(noise, nCycles) {
    if (noise.progTimerMax <= 0) {
      noise.progTimerCount -= nCycles;
      noise.accValue += nCycles * noise.sampleValue;
      return;
    }
    let count = noise.progTimerCount;
    if (count < 1) count = 1;
    let remaining = nCycles;
    if (count > remaining) {
      noise.progTimerCount = count - remaining;
      noise.accValue += noise.sampleValue * remaining;
      return;
    }
    const period = noise.progTimerMax;
    const mode = noise.randomMode === 0 ? 0 : 1;
    const volume = noise.isEnabled && noise.lengthCounter > 0 ? noise.masterVolume : 0;
    let sum = noise.sampleValue * (count - 1);
    remaining -= count;
    let state = noiseStep(noise.shiftReg & 32767, mode);
    const firstBit = state & 1 ^ 1;
    const k = remaining / period | 0;
    remaining -= k * period;
    let ones = 0;
    let j = k;
    if (j >= 8) {
      const tables = noiseTables(mode);
      const next8 = tables.next8;
      const ones8 = tables.ones8;
      while (j >= 8) {
        ones += ones8[state];
        state = next8[state];
        j -= 8;
      }
    }
    for (; j > 0; j--) {
      state = noiseStep(state, mode);
      ones += state & 1 ^ 1;
    }
    const lastBit = state & 1 ^ 1;
    sum += volume * ((period - 1) * (firstBit + ones - lastBit) + (firstBit + ones) + lastBit * remaining);
    noise.shiftReg = state;
    noise.tmp = lastBit ? 0 : 32768;
    noise.randomBit = lastBit;
    noise.sampleValue = lastBit * volume;
    noise.progTimerCount = period - remaining;
    noise.accValue += sum;
  }
  // Set or clear the frame interrupt flag, updating the CPU's IRQ line.
  // The line is only asserted if IRQs are not inhibited by $4017 bit 6.
  _setFrameIrq(active) {
    this.frameIrqActive = active;
    this.nes.cpu.setIrqSource(IRQ_SOURCE_FRAME, active && this.frameIrqEnabled);
  }
  // The APU is clocked at half the CPU rate, so each CPU cycle is either the
  // first ("get") or second ("put") half of an APU cycle. The DMA unit
  // (which shares this clock) reads on get cycles and writes on put cycles,
  // so after an OAM DMA the CPU is always on a known phase; test ROMs rely
  // on this to time their $4015/$4017 accesses.
  // Returns true if the current CPU cycle is a "put" cycle.
  // See https://www.nesdev.org/wiki/APU#Glossary and https://www.nesdev.org/wiki/DMA
  _isPutCycle() {
    return (this.nes.cpu.cycles & 1) === 1;
  }
  // Fire any frame counter steps that are due. The step loop and period
  // wrap are separate: steps fire when the counter reaches each step's
  // cycle position, and the period wrap occurs when the counter reaches the
  // full period length (not immediately after the last step). This matters
  // because in 4-step mode, the last step fires at 29829 but the period wrap
  // (and 3rd IRQ assertion) occurs at 29830.
  // See https://www.nesdev.org/wiki/APU_Frame_Counter
  _advanceFrameSteps() {
    let steps = this.countSequence === 0 ? FRAME_STEPS_4 : FRAME_STEPS_5;
    let period = this.countSequence === 0 ? FRAME_PERIOD_4 : FRAME_PERIOD_5;
    for (; ; ) {
      if (this.frameStep < steps.length && this.frameCycleCounter >= steps[this.frameStep]) {
        this.fireFrameStep(this.frameStep);
        this.frameStep++;
      } else if (this.frameStep >= steps.length && this.frameCycleCounter >= period) {
        this.frameStep = 0;
        this.frameCycleCounter -= period;
        if (this.countSequence === 0) {
          this.frameIrqClearPending = false;
          this._setFrameIrq(this.frameIrqEnabled);
        }
      } else {
        break;
      }
    }
    this._updateNextFrameEvent();
  }
  // Cache the counter value at which _advanceFrameSteps next has work to
  // do, so clockCycle() only needs a single comparison.
  _updateNextFrameEvent() {
    let steps = this.countSequence === 0 ? FRAME_STEPS_4 : FRAME_STEPS_5;
    let period = this.countSequence === 0 ? FRAME_PERIOD_4 : FRAME_PERIOD_5;
    this.nextFrameEvent = this.frameStep < steps.length ? steps[this.frameStep] : period;
  }
  accSample(cycles) {
    if (this.triangle.sampleCondition) {
      this.triValue = Math.floor(
        (this.triangle.progTimerCount << 4) / (this.triangle.progTimerMax + 1)
      );
      if (this.triValue > 16) {
        this.triValue = 16;
      }
      if (this.triangle.triangleCounter >= 16) {
        this.triValue = 16 - this.triValue;
      }
      this.triValue += this.triangle.sampleValue;
    }
    this.smpTriangle += cycles * this.triValue;
    this.smpDmc += cycles * this.dmc.sample;
    this.accCount += cycles;
  }
  // Fire a frame counter step. Each step clocks different APU units depending
  // on the mode and step number.
  // See https://www.nesdev.org/wiki/APU_Frame_Counter
  fireFrameStep(step) {
    if (this.countSequence === 0) {
      switch (step) {
        case 0:
          this.clockQuarterFrame();
          break;
        case 1:
          this.clockQuarterFrame();
          this.clockHalfFrame();
          break;
        case 2:
          this.clockQuarterFrame();
          break;
        case 3:
          this.frameIrqClearPending = false;
          this._setFrameIrq(true);
          break;
        case 4:
          this.clockQuarterFrame();
          this.clockHalfFrame();
          this.frameIrqClearPending = false;
          this._setFrameIrq(true);
          break;
      }
    } else {
      switch (step) {
        case 0:
          this.clockQuarterFrame();
          break;
        case 1:
          this.clockQuarterFrame();
          this.clockHalfFrame();
          break;
        case 2:
          this.clockQuarterFrame();
          break;
        case 3:
          break;
        case 4:
          this.clockQuarterFrame();
          this.clockHalfFrame();
          break;
      }
    }
  }
  // Quarter frame: clock envelopes and triangle linear counter (~240Hz)
  clockQuarterFrame() {
    this._flushAudio();
    this.square1.clockEnvDecay();
    this.square2.clockEnvDecay();
    this.noise.clockEnvDecay();
    this.triangle.clockLinearCounter();
  }
  // Half frame: clock length counters and sweep units (~120Hz)
  clockHalfFrame() {
    this.triangle.clockLengthCounter();
    this.square1.clockLengthCounter();
    this.square2.clockLengthCounter();
    this.noise.clockLengthCounter();
    this.square1.clockSweep();
    this.square2.clockSweep();
  }
  // Samples the channels, mixes the output together, then writes to buffer.
  sample() {
    let square1, square2, triangle, dmc;
    const n = this.accCount;
    if (n > 0) {
      const s1 = this.smpSquare1;
      const s2 = this.smpSquare2;
      const t = this.smpTriangle;
      const d = this.smpDmc;
      square1 = s1 === 0 ? 0 : Math.floor((s1 << 4) / n);
      square2 = s2 === 0 ? 0 : Math.floor((s2 << 4) / n);
      triangle = t === 0 ? 0 : Math.floor(t / n);
      dmc = d === 0 ? 0 : Math.floor((d << 4) / n);
      this.accCount = 0;
    } else {
      square1 = this.square1.sampleValue << 4;
      square2 = this.square2.sampleValue << 4;
      triangle = this.triangle.sampleValue;
      dmc = this.dmc.sample << 4;
    }
    const noiseChannel = this.noise;
    const noiseAcc = noiseChannel.accValue;
    const noise = noiseAcc === 0 ? 0 : Math.floor((noiseAcc << 4) / noiseChannel.accCount);
    noiseChannel.accValue = noise >> 4;
    noiseChannel.accCount = 1;
    const squareTable = this.square_table;
    const tndTable = this.tnd_table;
    const squareMax = squareTable.length - 1;
    const tndMax = tndTable.length - 1;
    const triangle3 = 3 * triangle;
    const noise2 = noise << 1;
    let sq_index = square1 * this.stereoPosLSquare1 + square2 * this.stereoPosLSquare2 >> 8;
    let tnd_index = triangle3 * this.stereoPosLTriangle + noise2 * this.stereoPosLNoise + dmc * this.stereoPosLDMC >> 8;
    if (sq_index > squareMax) sq_index = squareMax;
    if (tnd_index > tndMax) tnd_index = tndMax;
    let sampleValueL = squareTable[sq_index] + tndTable[tnd_index] - this.dcValue;
    sq_index = square1 * this.stereoPosRSquare1 + square2 * this.stereoPosRSquare2 >> 8;
    tnd_index = triangle3 * this.stereoPosRTriangle + noise2 * this.stereoPosRNoise + dmc * this.stereoPosRDMC >> 8;
    if (sq_index > squareMax) sq_index = squareMax;
    if (tnd_index > tndMax) tnd_index = tndMax;
    let sampleValueR = squareTable[sq_index] + tndTable[tnd_index] - this.dcValue;
    let smpDiffL = sampleValueL - this.prevSampleL;
    this.prevSampleL += smpDiffL;
    this.smpAccumL += smpDiffL - (this.smpAccumL >> 10);
    sampleValueL = this.smpAccumL;
    let smpDiffR = sampleValueR - this.prevSampleR;
    this.prevSampleR += smpDiffR;
    this.smpAccumR += smpDiffR - (this.smpAccumR >> 10);
    sampleValueR = this.smpAccumR;
    if (sampleValueL > this.maxSample) {
      this.maxSample = sampleValueL;
    }
    if (sampleValueL < this.minSample) {
      this.minSample = sampleValueL;
    }
    if (this.nes.opts.onAudioSample) {
      this.nes.opts.onAudioSample(sampleValueL / 32768, sampleValueR / 32768);
    }
    this.smpSquare1 = 0;
    this.smpSquare2 = 0;
    this.smpTriangle = 0;
    this.smpDmc = 0;
  }
  getLengthMax(value) {
    return this.lengthLookup[value >> 3];
  }
  getDmcFrequency(value) {
    if (value >= 0 && value < 16) {
      return this.dmcFreqLookup[value];
    }
    return 0;
  }
  getNoiseWaveLength(value) {
    if (value >= 0 && value < 16) {
      return this.noiseWavelengthLookup[value];
    }
    return 0;
  }
  // Recalculate the sample timer for a non-standard host frame rate.
  // At 60fps the timer fires once per (CPU_FREQ / sampleRate) cycles. If the
  // host calls frame() at a different rate, scale proportionally so the total
  // audio output per second stays constant.
  setFrameRate(rate) {
    this.sampleTimerMax = Math.floor(
      1024 * CPU_FREQ_NTSC * rate / (this.sampleRate * 60)
    );
  }
  setPanning(pos) {
    for (let i = 0; i < 5; i++) {
      this.panning[i] = pos[i];
    }
    this.updateStereoPos();
  }
  setMasterVolume(value) {
    if (value < 0) {
      value = 0;
    }
    if (value > 256) {
      value = 256;
    }
    this.masterVolume = value;
    this.updateStereoPos();
  }
  updateStereoPos() {
    this.stereoPosLSquare1 = this.panning[0] * this.masterVolume >> 8;
    this.stereoPosLSquare2 = this.panning[1] * this.masterVolume >> 8;
    this.stereoPosLTriangle = this.panning[2] * this.masterVolume >> 8;
    this.stereoPosLNoise = this.panning[3] * this.masterVolume >> 8;
    this.stereoPosLDMC = this.panning[4] * this.masterVolume >> 8;
    this.stereoPosRSquare1 = this.masterVolume - this.stereoPosLSquare1;
    this.stereoPosRSquare2 = this.masterVolume - this.stereoPosLSquare2;
    this.stereoPosRTriangle = this.masterVolume - this.stereoPosLTriangle;
    this.stereoPosRNoise = this.masterVolume - this.stereoPosLNoise;
    this.stereoPosRDMC = this.masterVolume - this.stereoPosLDMC;
  }
  initLengthLookup() {
    this.lengthLookup = [
      10,
      254,
      20,
      2,
      40,
      4,
      80,
      6,
      160,
      8,
      60,
      10,
      14,
      12,
      26,
      14,
      12,
      16,
      24,
      18,
      48,
      20,
      96,
      22,
      192,
      24,
      72,
      26,
      16,
      28,
      32,
      30
    ];
  }
  initDmcFrequencyLookup() {
    this.dmcFreqLookup = new Array(16);
    this.dmcFreqLookup[0] = 3424;
    this.dmcFreqLookup[1] = 3040;
    this.dmcFreqLookup[2] = 2720;
    this.dmcFreqLookup[3] = 2560;
    this.dmcFreqLookup[4] = 2288;
    this.dmcFreqLookup[5] = 2032;
    this.dmcFreqLookup[6] = 1808;
    this.dmcFreqLookup[7] = 1712;
    this.dmcFreqLookup[8] = 1520;
    this.dmcFreqLookup[9] = 1280;
    this.dmcFreqLookup[10] = 1136;
    this.dmcFreqLookup[11] = 1024;
    this.dmcFreqLookup[12] = 848;
    this.dmcFreqLookup[13] = 672;
    this.dmcFreqLookup[14] = 576;
    this.dmcFreqLookup[15] = 432;
  }
  initNoiseWavelengthLookup() {
    this.noiseWavelengthLookup = new Array(16);
    this.noiseWavelengthLookup[0] = 4;
    this.noiseWavelengthLookup[1] = 8;
    this.noiseWavelengthLookup[2] = 16;
    this.noiseWavelengthLookup[3] = 32;
    this.noiseWavelengthLookup[4] = 64;
    this.noiseWavelengthLookup[5] = 96;
    this.noiseWavelengthLookup[6] = 128;
    this.noiseWavelengthLookup[7] = 160;
    this.noiseWavelengthLookup[8] = 202;
    this.noiseWavelengthLookup[9] = 254;
    this.noiseWavelengthLookup[10] = 380;
    this.noiseWavelengthLookup[11] = 508;
    this.noiseWavelengthLookup[12] = 762;
    this.noiseWavelengthLookup[13] = 1016;
    this.noiseWavelengthLookup[14] = 2034;
    this.noiseWavelengthLookup[15] = 4068;
  }
  initDACtables() {
    let value, ival, i;
    let max_sqr = 0;
    let max_tnd = 0;
    this.square_table = new Int32Array(32 * 16);
    this.tnd_table = new Int32Array(204 * 16);
    for (i = 0; i < 32 * 16; i++) {
      value = 95.52 / (8128 / (i / 16) + 100);
      value *= 0.98411;
      value *= 5e4;
      ival = Math.floor(value);
      this.square_table[i] = ival;
      if (ival > max_sqr) {
        max_sqr = ival;
      }
    }
    for (i = 0; i < 204 * 16; i++) {
      value = 163.67 / (24329 / (i / 16) + 100);
      value *= 0.98411;
      value *= 5e4;
      ival = Math.floor(value);
      this.tnd_table[i] = ival;
      if (ival > max_tnd) {
        max_tnd = ival;
      }
    }
    this.dacRange = max_sqr + max_tnd;
    this.dcValue = this.dacRange / 2;
  }
  toJSON() {
    this.catchUp(this.nes.cpu.cycles);
    this._runSilentChannels();
    let obj = toJSON(this);
    obj.dmc = this.dmc.toJSON();
    obj.noise = this.noise.toJSON();
    obj.square1 = this.square1.toJSON();
    obj.square2 = this.square2.toJSON();
    obj.triangle = this.triangle.toJSON();
    return obj;
  }
  fromJSON(s) {
    fromJSON(this, s);
    this.dmc.fromJSON(s.dmc);
    this.noise.fromJSON(s.noise);
    this.square1.fromJSON(s.square1);
    this.square2.fromJSON(s.square2);
    this.triangle.fromJSON(s.triangle);
    this._scheduleNextEvent();
  }
};
__publicField(PAPU, "JSON_PROPERTIES", [
  "channelEnableValue",
  "sampleRate",
  "frameIrqEnabled",
  "frameIrqActive",
  "frameIrqClearPending",
  "frameIrqClearDelay",
  "nextFrameEvent",
  "pendingAudioCycles",
  "lastCycle",
  "startedPlaying",
  "recordOutput",
  "frameCycleCounter",
  "frameStep",
  "countSequence",
  "sampleTimer",
  "sampleTimerMax",
  "sampleCount",
  "triValue",
  "smpSquare1",
  "smpSquare2",
  "smpTriangle",
  "smpDmc",
  "accCount",
  "prevSampleL",
  "prevSampleR",
  "smpAccumL",
  "smpAccumR",
  "masterVolume",
  "stereoPosLSquare1",
  "stereoPosLSquare2",
  "stereoPosLTriangle",
  "stereoPosLNoise",
  "stereoPosLDMC",
  "stereoPosRSquare1",
  "stereoPosRSquare2",
  "stereoPosRTriangle",
  "stereoPosRNoise",
  "stereoPosRDMC",
  "maxSample",
  "minSample",
  "panning"
]);
var papu_default = PAPU;

// ../../../tmp/cores/jsnes/src/gamegenie.js
var LETTER_VALUES = "APZLGITYEOXUKSVN";
function toDigit(letter) {
  return LETTER_VALUES.indexOf(letter);
}
function toLetter(digit) {
  return LETTER_VALUES[digit];
}
function toHex(n, width) {
  const s = n.toString(16);
  return "0000".substring(0, width - s.length) + s;
}
var GameGenie = class {
  constructor() {
    this.patches = [];
    this.enabled = true;
    this.onChange = null;
  }
  setEnabled(enabled) {
    this.enabled = enabled;
    if (this.onChange) this.onChange();
  }
  addCode(code) {
    const patch = this.decode(code);
    if (!patch) {
      throw new Error(`Invalid Game Genie code: ${code}`);
    }
    this.patches.push(patch);
    if (this.onChange) this.onChange();
  }
  addPatch(addr, value, key) {
    this.patches.push({ addr, value, key });
    if (this.onChange) this.onChange();
  }
  removeAllCodes() {
    this.patches = [];
    if (this.onChange) this.onChange();
  }
  // Apply Game Genie patches to a value being read from the given address.
  // Game Genie works by intercepting ROM reads and substituting values.
  // The address is masked to 15 bits because Game Genie ignores the
  // highest bit (ROM is mirrored in $8000-$FFFF).
  applyCodes(addr, value) {
    if (!this.enabled) return value;
    for (let i = 0; i < this.patches.length; ++i) {
      if (this.patches[i].addr === (addr & 32767)) {
        if (this.patches[i].key === void 0 || this.patches[i].key === value) {
          return this.patches[i].value;
        }
      }
    }
    return value;
  }
  decode(code) {
    if (code.includes(":")) return this.decodeHex(code);
    const digits = code.toUpperCase().split("").map(toDigit);
    let value = ((digits[0] & 8) << 4) + ((digits[1] & 7) << 4) + (digits[0] & 7);
    const addr = ((digits[3] & 7) << 12) + ((digits[4] & 8) << 8) + ((digits[5] & 7) << 8) + ((digits[1] & 8) << 4) + ((digits[2] & 7) << 4) + (digits[3] & 8) + (digits[4] & 7);
    let key;
    if (digits.length === 8) {
      value += digits[7] & 8;
      key = ((digits[6] & 8) << 4) + ((digits[7] & 7) << 4) + (digits[5] & 8) + (digits[6] & 7);
    } else {
      value += digits[5] & 8;
    }
    const wantskey = !!(digits[2] >> 3);
    return { value, addr, wantskey, key };
  }
  encodeHex(addr, value, key, wantskey) {
    let s = toHex(addr, 4) + ":" + toHex(value, 2);
    if (key !== void 0 || wantskey) {
      s += "?";
    }
    if (key !== void 0) {
      s += toHex(key, 2);
    }
    return s;
  }
  decodeHex(s) {
    const match = s.match(/([0-9a-fA-F]+):([0-9a-fA-F]+)(\?[0-9a-fA-F]*)?/);
    if (!match) return null;
    const addr = parseInt(match[1], 16);
    const value = parseInt(match[2], 16);
    const wantskey = match[3] !== void 0;
    const key = match[3] !== void 0 && match[3].length > 1 ? parseInt(match[3].substring(1), 16) : void 0;
    return { value, addr, wantskey, key };
  }
  encode(addr, value, key, wantskey) {
    const digits = Array(6);
    digits[0] = (value & 7) + (value >> 4 & 8);
    digits[1] = (value >> 4 & 7) + (addr >> 4 & 8);
    digits[2] = addr >> 4 & 7;
    digits[3] = (addr >> 12) + (addr & 8);
    digits[4] = (addr & 7) + (addr >> 8 & 8);
    digits[5] = addr >> 8 & 7;
    if (key === void 0) {
      digits[5] += value & 8;
      if (wantskey) digits[2] += 8;
    } else {
      digits[2] += 8;
      digits[5] += key & 8;
      digits[6] = (key & 7) + (key >> 4 & 8);
      digits[7] = (key >> 4 & 7) + (value & 8);
    }
    const code = digits.map(toLetter).join("");
    return code;
  }
};
var gamegenie_default = GameGenie;

// ../../../tmp/cores/jsnes/src/mappers/mapper1.js
var Mapper1 = class extends mapper0_default {
  constructor(nes) {
    super(nes);
    this.regBuffer = 0;
    this.regBufferCounter = 0;
    this.mirroring = 0;
    this.oneScreenMirroring = 0;
    this.prgSwitchingArea = 1;
    this.prgSwitchingSize = 1;
    this.vromSwitchingSize = 0;
    this.romSelectionReg0 = 0;
    this.romSelectionReg1 = 0;
    this.romBankSelect = 0;
    this.romBankSelectValid = true;
  }
  write(address, value) {
    if (address < 32768) {
      super.write(address, value);
      return;
    }
    if ((value & 128) !== 0) {
      this.regBufferCounter = 0;
      this.regBuffer = 0;
      if (this.getRegNumber(address) === 0) {
        this.prgSwitchingArea = 1;
        this.prgSwitchingSize = 1;
      }
    } else {
      this.regBuffer = this.regBuffer & 255 - (1 << this.regBufferCounter) | (value & 1) << this.regBufferCounter;
      this.regBufferCounter++;
      if (this.regBufferCounter === 5) {
        this.setReg(this.getRegNumber(address), this.regBuffer);
        this.regBuffer = 0;
        this.regBufferCounter = 0;
      }
    }
  }
  setReg(reg, value) {
    let tmp;
    switch (reg) {
      case 0:
        tmp = value & 3;
        if (tmp !== this.mirroring) {
          this.mirroring = tmp;
          if ((this.mirroring & 2) === 0) {
            this.nes.ppu.setMirroring(this.nes.rom.SINGLESCREEN_MIRRORING);
          } else if ((this.mirroring & 1) !== 0) {
            this.nes.ppu.setMirroring(this.nes.rom.HORIZONTAL_MIRRORING);
          } else {
            this.nes.ppu.setMirroring(this.nes.rom.VERTICAL_MIRRORING);
          }
        }
        this.prgSwitchingArea = value >> 2 & 1;
        this.prgSwitchingSize = value >> 3 & 1;
        this.vromSwitchingSize = value >> 4 & 1;
        if (this.usesSuromPrgBanking() && this.romBankSelectValid) {
          this.applySuromPrgBanking();
        }
        break;
      case 1:
        this.romSelectionReg0 = value >> 4 & 1;
        if (this.nes.rom.vromCount > 0) {
          if (this.vromSwitchingSize === 0) {
            if (this.romSelectionReg0 === 0) {
              this.load8kVromBank(value & 15, 0);
            } else {
              this.load8kVromBank(
                Math.floor(this.nes.rom.vromCount / 2) + (value & 15),
                0
              );
            }
          } else {
            if (this.romSelectionReg0 === 0) {
              this.loadVromBank(value & 15, 0);
            } else {
              this.loadVromBank(
                Math.floor(this.nes.rom.vromCount / 2) + (value & 15),
                0
              );
            }
          }
        }
        if (this.usesSuromPrgBanking() && this.romBankSelectValid) {
          this.applySuromPrgBanking();
        }
        break;
      case 2:
        this.romSelectionReg1 = value >> 4 & 1;
        if (this.nes.rom.vromCount > 0) {
          if (this.vromSwitchingSize === 1) {
            if (this.romSelectionReg1 === 0) {
              this.loadVromBank(value & 15, 4096);
            } else {
              this.loadVromBank(
                Math.floor(this.nes.rom.vromCount / 2) + (value & 15),
                4096
              );
            }
          }
        }
        break;
      default: {
        this.romBankSelect = value & 15;
        this.romBankSelectValid = true;
        if (this.usesSuromPrgBanking()) {
          this.applySuromPrgBanking();
        } else {
          let bank;
          let baseBank = 0;
          if (this.nes.rom.romCount >= 32) {
            if (this.vromSwitchingSize === 0) {
              if (this.romSelectionReg0 === 1) {
                baseBank = 16;
              }
            } else {
              baseBank = (this.romSelectionReg0 | this.romSelectionReg1 << 1) << 3;
            }
          } else if (this.nes.rom.romCount >= 16) {
            if (this.romSelectionReg0 === 1) {
              baseBank = 8;
            }
          }
          if (this.prgSwitchingSize === 0) {
            bank = baseBank + (value & 15);
            this.load32kRomBank(bank, 32768);
          } else {
            bank = baseBank * 2 + (value & 15);
            if (this.prgSwitchingArea === 0) {
              this.loadRomBank(bank, 49152);
            } else {
              this.loadRomBank(bank, 32768);
            }
          }
        }
        break;
      }
    }
  }
  isSurom() {
    return this.nes.rom.romCount === 32 && this.nes.rom.vromCount === 0;
  }
  usesSuromPrgBanking() {
    return this.isSurom() && this.vromSwitchingSize === 0;
  }
  applySuromPrgBanking() {
    const pageBase = this.romSelectionReg0 << 4;
    const selectedBank = pageBase + this.romBankSelect;
    if (this.prgSwitchingSize === 0) {
      const firstBank = selectedBank & ~1;
      this.loadRomBank(firstBank, 32768);
      this.loadRomBank(firstBank + 1, 49152);
    } else if (this.prgSwitchingArea === 0) {
      this.loadRomBank(pageBase, 32768);
      this.loadRomBank(selectedBank, 49152);
    } else {
      this.loadRomBank(selectedBank, 32768);
      this.loadRomBank(pageBase + 15, 49152);
    }
  }
  // Returns the register number from the address written to:
  getRegNumber(address) {
    if (address >= 32768 && address <= 40959) {
      return 0;
    } else if (address >= 40960 && address <= 49151) {
      return 1;
    } else if (address >= 49152 && address <= 57343) {
      return 2;
    } else {
      return 3;
    }
  }
  loadROM() {
    if (!this.nes.rom.valid) {
      throw new Error("MMC1: Invalid ROM! Unable to load.");
    }
    this.loadRomBank(0, 32768);
    this.loadRomBank(this.nes.rom.romCount - 1, 49152);
    this.loadCHRROM();
    this.loadBatteryRam();
    this.nes.cpu.requestIrq(this.nes.cpu.IRQ_RESET);
  }
  // eslint-disable-next-line no-unused-vars
  switchLowHighPrgRom(oldSetting) {
  }
  switch16to32() {
  }
  switch32to16() {
  }
  toJSON() {
    let s = super.toJSON();
    s.mirroring = this.mirroring;
    s.oneScreenMirroring = this.oneScreenMirroring;
    s.prgSwitchingArea = this.prgSwitchingArea;
    s.prgSwitchingSize = this.prgSwitchingSize;
    s.vromSwitchingSize = this.vromSwitchingSize;
    s.romSelectionReg0 = this.romSelectionReg0;
    s.romSelectionReg1 = this.romSelectionReg1;
    s.romBankSelect = this.romBankSelect;
    s.romBankSelectValid = this.romBankSelectValid;
    s.regBuffer = this.regBuffer;
    s.regBufferCounter = this.regBufferCounter;
    return s;
  }
  fromJSON(s) {
    super.fromJSON(s);
    this.mirroring = s.mirroring;
    this.oneScreenMirroring = s.oneScreenMirroring;
    this.prgSwitchingArea = s.prgSwitchingArea;
    this.prgSwitchingSize = s.prgSwitchingSize;
    this.vromSwitchingSize = s.vromSwitchingSize;
    this.romSelectionReg0 = s.romSelectionReg0;
    this.romSelectionReg1 = s.romSelectionReg1;
    this.romBankSelect = s.romBankSelect;
    this.romBankSelectValid = s.romBankSelectValid === true;
    this.regBuffer = s.regBuffer;
    this.regBufferCounter = s.regBufferCounter;
  }
};
__publicField(Mapper1, "mapperName", "MMC1");
var mapper1_default = Mapper1;

// ../../../tmp/cores/jsnes/src/mappers/mapper2.js
var Mapper2 = class extends mapper0_default {
  constructor(nes) {
    super(nes);
  }
  write(address, value) {
    if (address < 32768) {
      super.write(address, value);
      return;
    } else {
      this.loadRomBank(value, 32768);
    }
  }
  loadROM() {
    if (!this.nes.rom.valid) {
      throw new Error("UNROM: Invalid ROM! Unable to load.");
    }
    this.loadRomBank(0, 32768);
    this.loadRomBank(this.nes.rom.romCount - 1, 49152);
    this.loadCHRROM();
    this.nes.cpu.requestIrq(this.nes.cpu.IRQ_RESET);
  }
};
__publicField(Mapper2, "mapperName", "UxROM");
var mapper2_default = Mapper2;

// ../../../tmp/cores/jsnes/src/mappers/mapper3.js
var Mapper3 = class extends mapper0_default {
  constructor(nes) {
    super(nes);
  }
  write(address, value) {
    if (address < 32768) {
      super.write(address, value);
      return;
    } else {
      this.load8kVromBank(value * 2, 0);
    }
  }
};
__publicField(Mapper3, "mapperName", "CNROM");
var mapper3_default = Mapper3;

// ../../../tmp/cores/jsnes/src/mappers/mapper4.js
var _Mapper4 = class _Mapper4 extends mapper0_default {
  constructor(nes) {
    super(nes);
    this.command = 0;
    this.prgAddressSelect = 0;
    this.chrAddressSelect = 0;
    this.pageNumber = 0;
    this.irqCounter = 0;
    this.irqLatchValue = 0;
    this.irqEnable = 0;
    this.prgAddressChanged = false;
  }
  write(address, value) {
    if (address < 32768) {
      super.write(address, value);
      return;
    }
    switch (address & 57345) {
      case 32768: {
        this.command = value & 7;
        const tmp = value >> 6 & 1;
        if (tmp !== this.prgAddressSelect) {
          this.prgAddressChanged = true;
        }
        this.prgAddressSelect = tmp;
        this.chrAddressSelect = value >> 7 & 1;
        break;
      }
      case 32769:
        this.executeCommand(this.command, value);
        break;
      case 40960:
        if ((value & 1) !== 0) {
          this.nes.ppu.setMirroring(this.nes.rom.HORIZONTAL_MIRRORING);
        } else {
          this.nes.ppu.setMirroring(this.nes.rom.VERTICAL_MIRRORING);
        }
        break;
      case 40961:
        break;
      case 49152:
        this.irqCounter = value;
        break;
      case 49153:
        this.irqLatchValue = value;
        break;
      case 57344:
        this.irqEnable = 0;
        this.nes.cpu.clearIrq();
        break;
      case 57345:
        this.irqEnable = 1;
        break;
    }
  }
  executeCommand(cmd, arg) {
    switch (cmd) {
      case _Mapper4.CMD_SEL_2_1K_VROM_0000:
        if (this.chrAddressSelect === 0) {
          this.load1kVromBank(arg, 0);
          this.load1kVromBank(arg + 1, 1024);
        } else {
          this.load1kVromBank(arg, 4096);
          this.load1kVromBank(arg + 1, 5120);
        }
        break;
      case _Mapper4.CMD_SEL_2_1K_VROM_0800:
        if (this.chrAddressSelect === 0) {
          this.load1kVromBank(arg, 2048);
          this.load1kVromBank(arg + 1, 3072);
        } else {
          this.load1kVromBank(arg, 6144);
          this.load1kVromBank(arg + 1, 7168);
        }
        break;
      case _Mapper4.CMD_SEL_1K_VROM_1000:
        if (this.chrAddressSelect === 0) {
          this.load1kVromBank(arg, 4096);
        } else {
          this.load1kVromBank(arg, 0);
        }
        break;
      case _Mapper4.CMD_SEL_1K_VROM_1400:
        if (this.chrAddressSelect === 0) {
          this.load1kVromBank(arg, 5120);
        } else {
          this.load1kVromBank(arg, 1024);
        }
        break;
      case _Mapper4.CMD_SEL_1K_VROM_1800:
        if (this.chrAddressSelect === 0) {
          this.load1kVromBank(arg, 6144);
        } else {
          this.load1kVromBank(arg, 2048);
        }
        break;
      case _Mapper4.CMD_SEL_1K_VROM_1C00:
        if (this.chrAddressSelect === 0) {
          this.load1kVromBank(arg, 7168);
        } else {
          this.load1kVromBank(arg, 3072);
        }
        break;
      case _Mapper4.CMD_SEL_ROM_PAGE1:
        if (this.prgAddressChanged) {
          if (this.prgAddressSelect === 0) {
            this.load8kRomBank((this.nes.rom.romCount - 1) * 2, 49152);
          } else {
            this.load8kRomBank((this.nes.rom.romCount - 1) * 2, 32768);
          }
          this.prgAddressChanged = false;
        }
        if (this.prgAddressSelect === 0) {
          this.load8kRomBank(arg, 32768);
        } else {
          this.load8kRomBank(arg, 49152);
        }
        break;
      case _Mapper4.CMD_SEL_ROM_PAGE2:
        this.load8kRomBank(arg, 40960);
        if (this.prgAddressChanged) {
          if (this.prgAddressSelect === 0) {
            this.load8kRomBank((this.nes.rom.romCount - 1) * 2, 49152);
          } else {
            this.load8kRomBank((this.nes.rom.romCount - 1) * 2, 32768);
          }
          this.prgAddressChanged = false;
        }
    }
  }
  loadROM() {
    if (!this.nes.rom.valid) {
      throw new Error("MMC3: Invalid ROM! Unable to load.");
    }
    this.load8kRomBank((this.nes.rom.romCount - 1) * 2, 49152);
    this.load8kRomBank((this.nes.rom.romCount - 1) * 2 + 1, 57344);
    this.load8kRomBank(0, 32768);
    this.load8kRomBank(1, 40960);
    this.loadCHRROM();
    this.loadBatteryRam();
    this.nes.cpu.requestIrq(this.nes.cpu.IRQ_RESET);
  }
  // See Mapper0.irqClocksUntilIrq(). The counter only counts while IRQs
  // are enabled, and the IRQ fires when it goes below 0.
  irqClocksUntilIrq() {
    if (this.irqEnable !== 1) return Infinity;
    return this.irqCounter > 0 ? this.irqCounter + 1 : 1;
  }
  clockIrqCounter() {
    if (this.irqEnable === 1) {
      this.irqCounter--;
      if (this.irqCounter < 0) {
        this.nes.cpu.requestIrq(this.nes.cpu.IRQ_NORMAL);
        this.irqCounter = this.irqLatchValue;
      }
    }
  }
  toJSON() {
    let s = super.toJSON();
    s.command = this.command;
    s.prgAddressSelect = this.prgAddressSelect;
    s.chrAddressSelect = this.chrAddressSelect;
    s.pageNumber = this.pageNumber;
    s.irqCounter = this.irqCounter;
    s.irqLatchValue = this.irqLatchValue;
    s.irqEnable = this.irqEnable;
    s.prgAddressChanged = this.prgAddressChanged;
    return s;
  }
  fromJSON(s) {
    super.fromJSON(s);
    this.command = s.command;
    this.prgAddressSelect = s.prgAddressSelect;
    this.chrAddressSelect = s.chrAddressSelect;
    this.pageNumber = s.pageNumber;
    this.irqCounter = s.irqCounter;
    this.irqLatchValue = s.irqLatchValue;
    this.irqEnable = s.irqEnable;
    this.prgAddressChanged = s.prgAddressChanged;
  }
};
__publicField(_Mapper4, "mapperName", "MMC3");
__publicField(_Mapper4, "CMD_SEL_2_1K_VROM_0000", 0);
__publicField(_Mapper4, "CMD_SEL_2_1K_VROM_0800", 1);
__publicField(_Mapper4, "CMD_SEL_1K_VROM_1000", 2);
__publicField(_Mapper4, "CMD_SEL_1K_VROM_1400", 3);
__publicField(_Mapper4, "CMD_SEL_1K_VROM_1800", 4);
__publicField(_Mapper4, "CMD_SEL_1K_VROM_1C00", 5);
__publicField(_Mapper4, "CMD_SEL_ROM_PAGE1", 6);
__publicField(_Mapper4, "CMD_SEL_ROM_PAGE2", 7);
var Mapper4 = _Mapper4;
var mapper4_default = Mapper4;

// ../../../tmp/cores/jsnes/src/mappers/mapper5.js
var Mapper5 = class extends mapper0_default {
  constructor(nes) {
    super(nes);
    this.irqClockDot = 339;
    this.prgMode = 3;
    this.prgBankReg = new Uint8Array(5);
    this.prgBankReg[4] = 255;
    this.prgRam = new Uint8Array(65536);
    this.prgRamProtectA = 3;
    this.prgRamProtectB = 3;
    this.chrMode = 3;
    this.chrBankA = new Uint16Array(8);
    this.chrBankB = new Uint16Array(4);
    this.chrUpperBits = 0;
    this.lastChrWrite = 0;
    this.ntMapping = new Uint8Array(4);
    this.exramMode = 0;
    this.exram = new Uint8Array(1024);
    this.fillTile = 0;
    this.fillAttr = 0;
    this.irqTarget = 0;
    this.irqEnabled = false;
    this.irqPending = false;
    this.inFrame = false;
    this.irqCounter = 0;
    this.multA = 0;
    this.multB = 0;
    this.splitEnabled = false;
    this.splitRight = false;
    this.splitTile = 0;
    this.splitScroll = 0;
    this.splitPage = 0;
    this.pulse1 = this._initPulse();
    this.pulse2 = this._initPulse();
    this.pcmValue = 0;
    this.pcmReadMode = false;
    this.pcmIrqEnabled = false;
    this.audioEnabled = 0;
    this._chrBankTarget = -1;
  }
  // Initialize a pulse channel state object.
  // MMC5 pulse channels are like APU square channels minus the sweep unit.
  _initPulse() {
    return {
      enabled: false,
      dutyCycle: 0,
      // 2-bit duty
      lengthHalt: false,
      // envelope loop / length counter halt
      constantVolume: false,
      volume: 0,
      // 4-bit volume/envelope
      timer: 0,
      // 11-bit timer period
      timerCounter: 0,
      lengthCounter: 0,
      envelopeCounter: 0,
      envelopeDecay: 15,
      envelopeStart: false,
      sequencePos: 0
    };
  }
  // --- CPU Read Handler ---
  // Override load() to handle MMC5 register reads and banked PRG access.
  load(address) {
    address &= 65535;
    if (address < 20480) {
      return super.load(address);
    }
    if (address === 20501) {
      let val = 0;
      if (this.pulse1.lengthCounter > 0) val |= 1;
      if (this.pulse2.lengthCounter > 0) val |= 2;
      return val;
    }
    if (address === 20496) {
      return 0;
    }
    if (address >= 20736 && address <= 20740) {
      return this.nes.cpu.dataBus;
    }
    if (address === 20741) {
      return this.nes.cpu.dataBus;
    }
    if (address === 20996) {
      let ppu = this.nes.ppu;
      let rendering = ppu.scanline >= 20 && ppu.scanline <= 260 && (ppu.f_bgVisibility === 1 || ppu.f_spVisibility === 1);
      if (!rendering) {
        this.inFrame = false;
      }
      let val = 0;
      if (this.irqPending) val |= 128;
      if (this.inFrame) val |= 64;
      this.irqPending = false;
      this.nes.cpu.clearIrq();
      return val;
    }
    if (address === 20997) {
      return this.multA * this.multB & 255;
    }
    if (address === 20998) {
      return this.multA * this.multB >> 8 & 255;
    }
    if (address >= 23552 && address <= 24575) {
      if (this.exramMode >= 2) {
        return this.exram[address - 23552];
      }
      return this.nes.cpu.dataBus;
    }
    if (address < 24576) {
      return this.nes.cpu.dataBus;
    }
    if (address < 32768) {
      let bank = this.prgBankReg[0] & 7;
      let offset = bank * 8192 + (address - 24576);
      return this.prgRam[offset & 65535];
    }
    return this._readPrg(address);
  }
  // Read from banked PRG space ($8000-$FFFF).
  // In modes where a region can map to RAM (bit 7 of bank reg = 0),
  // reads come from prgRam. Otherwise, reads come from ROM.
  _readPrg(address) {
    let slot, reg, isRam, bank, base;
    switch (this.prgMode) {
      case 0:
        reg = this.prgBankReg[4];
        bank = (reg & 124) >> 2;
        return this._readPrgRom32k(bank, address - 32768);
      case 1:
        if (address < 49152) {
          reg = this.prgBankReg[2];
          isRam = (reg & 128) === 0;
          if (isRam) {
            bank = (reg & 6) >> 1;
            return this.prgRam[bank * 16384 + (address - 32768)];
          }
          bank = (reg & 126) >> 1;
          return this._readPrgRom16k(bank, address - 32768);
        } else {
          reg = this.prgBankReg[4];
          bank = (reg & 126) >> 1;
          return this._readPrgRom16k(bank, address - 49152);
        }
      case 2:
        if (address < 49152) {
          reg = this.prgBankReg[2];
          isRam = (reg & 128) === 0;
          if (isRam) {
            bank = (reg & 6) >> 1;
            return this.prgRam[bank * 16384 + (address - 32768)];
          }
          bank = (reg & 126) >> 1;
          return this._readPrgRom16k(bank, address - 32768);
        } else if (address < 57344) {
          reg = this.prgBankReg[3];
          isRam = (reg & 128) === 0;
          if (isRam) {
            bank = reg & 7;
            return this.prgRam[bank * 8192 + (address - 49152)];
          }
          bank = reg & 127;
          return this._readPrgRom8k(bank, address - 49152);
        } else {
          reg = this.prgBankReg[4];
          bank = reg & 127;
          return this._readPrgRom8k(bank, address - 57344);
        }
      case 3:
      default:
        if (address < 40960) {
          slot = 1;
        } else if (address < 49152) {
          slot = 2;
        } else if (address < 57344) {
          slot = 3;
        } else {
          slot = 4;
        }
        reg = this.prgBankReg[slot];
        base = slot === 1 ? 32768 : slot === 2 ? 40960 : slot === 3 ? 49152 : 57344;
        if (slot < 4 && (reg & 128) === 0) {
          bank = reg & 7;
          return this.prgRam[bank * 8192 + (address - base)];
        }
        bank = reg & 127;
        return this._readPrgRom8k(bank, address - base);
    }
  }
  // Read a byte from PRG ROM given a 32K bank number and offset within it.
  _readPrgRom32k(bank32k, offset) {
    let bank16k = (bank32k * 2 + Math.floor(offset / 16384)) % this.nes.rom.romCount;
    let innerOffset = offset % 16384;
    return this.nes.rom.rom[bank16k][innerOffset];
  }
  // Read a byte from PRG ROM given a 16K bank number and offset within it.
  _readPrgRom16k(bank16k, offset) {
    bank16k %= this.nes.rom.romCount;
    return this.nes.rom.rom[bank16k][offset];
  }
  // Read a byte from PRG ROM given an 8K bank number and offset within it.
  _readPrgRom8k(bank8k, offset) {
    let bank16k = Math.floor(bank8k / 2) % this.nes.rom.romCount;
    let innerOffset = bank8k % 2 * 8192 + offset;
    if (bank16k < this.nes.rom.romCount) {
      return this.nes.rom.rom[bank16k][innerOffset];
    }
    return 0;
  }
  // --- CPU Write Handler ---
  write(address, value) {
    if (address < 20480) {
      super.write(address, value);
      return;
    }
    if (address >= 20480 && address <= 20483) {
      this._writePulse(this.pulse1, address - 20480, value);
      return;
    }
    if (address >= 20484 && address <= 20487) {
      this._writePulse(this.pulse2, address - 20484, value);
      return;
    }
    if (address === 20496) {
      this.pcmReadMode = (value & 1) !== 0;
      this.pcmIrqEnabled = (value & 128) !== 0;
      return;
    }
    if (address === 20497) {
      if (!this.pcmReadMode && value !== 0) {
        this.pcmValue = value;
      }
      return;
    }
    if (address === 20501) {
      this.audioEnabled = value & 3;
      this.pulse1.enabled = (value & 1) !== 0;
      this.pulse2.enabled = (value & 2) !== 0;
      if (!this.pulse1.enabled) this.pulse1.lengthCounter = 0;
      if (!this.pulse2.enabled) this.pulse2.lengthCounter = 0;
      return;
    }
    if (address === 20736) {
      this.prgMode = value & 3;
      this._syncPrg();
      return;
    }
    if (address === 20737) {
      this.chrMode = value & 3;
      this._syncChr();
      return;
    }
    if (address === 20738) {
      this.prgRamProtectA = value & 3;
      return;
    }
    if (address === 20739) {
      this.prgRamProtectB = value & 3;
      return;
    }
    if (address === 20740) {
      this.exramMode = value & 3;
      this.bgTileOverride = this.exramMode === 1;
      this._syncNametables();
      return;
    }
    if (address === 20741) {
      let v = value;
      this.ntMapping[0] = v & 3;
      v >>= 2;
      this.ntMapping[1] = v & 3;
      v >>= 2;
      this.ntMapping[2] = v & 3;
      v >>= 2;
      this.ntMapping[3] = v & 3;
      this._syncNametables();
      return;
    }
    if (address === 20742) {
      this.fillTile = value;
      this._syncNametables();
      return;
    }
    if (address === 20743) {
      this.fillAttr = value & 3;
      this._syncNametables();
      return;
    }
    if (address === 20755) {
      this.prgBankReg[0] = value & 7;
      return;
    }
    if (address >= 20756 && address <= 20759) {
      let idx = address - 20755;
      this.prgBankReg[idx] = value;
      this._syncPrg();
      return;
    }
    if (address >= 20768 && address <= 20775) {
      let reg = address - 20768;
      this.chrBankA[reg] = this.chrUpperBits << 8 | value;
      this.lastChrWrite = 0;
      this._syncChr();
      return;
    }
    if (address >= 20776 && address <= 20779) {
      let reg = address - 20776;
      this.chrBankB[reg] = this.chrUpperBits << 8 | value;
      this.lastChrWrite = 1;
      this._syncChr();
      return;
    }
    if (address === 20784) {
      this.chrUpperBits = value & 3;
      return;
    }
    if (address === 20992) {
      this.splitEnabled = (value & 128) !== 0;
      this.splitRight = (value & 64) !== 0;
      this.splitTile = value & 31;
      return;
    }
    if (address === 20993) {
      this.splitScroll = value;
      return;
    }
    if (address === 20994) {
      this.splitPage = value & 63;
      return;
    }
    if (address === 20995) {
      this.irqTarget = value;
      return;
    }
    if (address === 20996) {
      this.irqEnabled = (value & 128) !== 0;
      if (this.irqEnabled && this.irqPending) {
        this.nes.cpu.requestIrq(this.nes.cpu.IRQ_NORMAL);
      } else if (!this.irqEnabled) {
        this.nes.cpu.clearIrq();
      }
      return;
    }
    if (address === 20997) {
      this.multA = value;
      return;
    }
    if (address === 20998) {
      this.multB = value;
      return;
    }
    if (address >= 23552 && address <= 24575) {
      let exAddr = address - 23552;
      if (this.exramMode === 0 || this.exramMode === 1) {
        this.exram[exAddr] = this.inFrame ? value : 0;
        this._syncExramToVram(exAddr);
      } else if (this.exramMode === 2) {
        this.exram[exAddr] = value;
      }
      return;
    }
    if (address >= 24576 && address <= 32767) {
      if (this.prgRamProtectA === 2 && this.prgRamProtectB === 1) {
        let bank = this.prgBankReg[0] & 7;
        let offset = bank * 8192 + (address - 24576);
        this.prgRam[offset & 65535] = value;
        this.nes.cpu.mem[address] = value;
        this.nes.opts.onBatteryRamWrite(address, value);
      }
      return;
    }
    if (address >= 32768) {
      this._writePrg(address, value);
      return;
    }
  }
  // Handle writes to the PRG address space ($8000-$FFFF).
  // Some bank slots may be mapped to RAM if bit 7 of the bank register is 0.
  _writePrg(address, value) {
    let slot, reg, isRam, bank, base;
    switch (this.prgMode) {
      case 0:
        return;
      case 1:
        if (address < 49152) {
          reg = this.prgBankReg[2];
          isRam = (reg & 128) === 0;
          if (isRam && this._isPrgRamWritable()) {
            bank = (reg & 6) >> 1;
            this.prgRam[bank * 16384 + (address - 32768)] = value;
          }
        }
        return;
      case 2:
        if (address < 49152) {
          reg = this.prgBankReg[2];
          isRam = (reg & 128) === 0;
          if (isRam && this._isPrgRamWritable()) {
            bank = (reg & 6) >> 1;
            this.prgRam[bank * 16384 + (address - 32768)] = value;
          }
        } else if (address < 57344) {
          reg = this.prgBankReg[3];
          isRam = (reg & 128) === 0;
          if (isRam && this._isPrgRamWritable()) {
            bank = reg & 7;
            this.prgRam[bank * 8192 + (address - 49152)] = value;
          }
        }
        return;
      case 3:
      default:
        if (address < 40960) {
          slot = 1;
          base = 32768;
        } else if (address < 49152) {
          slot = 2;
          base = 40960;
        } else if (address < 57344) {
          slot = 3;
          base = 49152;
        } else {
          return;
        }
        reg = this.prgBankReg[slot];
        isRam = (reg & 128) === 0;
        if (isRam && this._isPrgRamWritable()) {
          bank = reg & 7;
          this.prgRam[bank * 8192 + (address - base)] = value;
        }
        return;
    }
  }
  // Check if PRG RAM writes are enabled via the two protection registers.
  _isPrgRamWritable() {
    return this.prgRamProtectA === 2 && this.prgRamProtectB === 1;
  }
  // --- PRG Synchronization ---
  // Copy the selected PRG ROM banks into CPU address space so the CPU can
  // read them directly. This follows the same approach as other mappers.
  // Called when prgMode or bank registers change.
  _syncPrg() {
    switch (this.prgMode) {
      case 0: {
        let reg = this.prgBankReg[4];
        let bank = (reg & 124) >> 2;
        this.load32kRomBank(bank, 32768);
        break;
      }
      case 1: {
        let regLo = this.prgBankReg[2];
        if (regLo & 128) {
          let bank16k = (regLo & 126) >> 1;
          this.loadRomBank(bank16k % this.nes.rom.romCount, 32768);
        }
        let regHi = this.prgBankReg[4];
        let bank16kHi = (regHi & 126) >> 1;
        this.loadRomBank(bank16kHi % this.nes.rom.romCount, 49152);
        break;
      }
      case 2: {
        let regA = this.prgBankReg[2];
        if (regA & 128) {
          let bank16k = (regA & 126) >> 1;
          this.loadRomBank(bank16k % this.nes.rom.romCount, 32768);
        }
        let regB = this.prgBankReg[3];
        if (regB & 128) {
          this.load8kRomBank(regB & 127, 49152);
        }
        let regC = this.prgBankReg[4];
        this.load8kRomBank(regC & 127, 57344);
        break;
      }
      case 3:
      default: {
        for (let i = 1; i <= 4; i++) {
          let reg = this.prgBankReg[i];
          let addr = 24576 + i * 8192;
          if (i === 4 || reg & 128) {
            this.load8kRomBank(reg & 127, addr);
          }
        }
        break;
      }
    }
  }
  // --- CHR Synchronization ---
  // Apply the current CHR bank registers to PPU pattern table memory.
  // See https://www.nesdev.org/wiki/MMC5#CHR_banking
  _syncChr() {
    this.nes.ppu.triggerRendering();
    this._chrBankTarget = -1;
    if (this.nes.ppu.f_spriteSize === 0) {
      this._applyChrSetA();
      this._chrBankTarget = 0;
    }
  }
  // Apply CHR bank set A ($5120-$5127) based on chrMode.
  _applyChrSetA() {
    if (this.nes.rom.vromCount === 0) return;
    switch (this.chrMode) {
      case 0:
        this.load8kVromBank((this.chrBankA[7] & 255) * 2, 0);
        break;
      case 1:
        this.loadVromBank(this.chrBankA[3] & 255, 0);
        this.loadVromBank(this.chrBankA[7] & 255, 4096);
        break;
      case 2:
        this.load2kVromBank(this.chrBankA[1] & 511, 0);
        this.load2kVromBank(this.chrBankA[3] & 511, 2048);
        this.load2kVromBank(this.chrBankA[5] & 511, 4096);
        this.load2kVromBank(this.chrBankA[7] & 511, 6144);
        break;
      case 3:
      default:
        for (let i = 0; i < 8; i++) {
          this.load1kVromBank(this.chrBankA[i] & 1023, i * 1024);
        }
        break;
    }
  }
  // Apply CHR bank set B ($5128-$512B) based on chrMode.
  // Set B uses only 4 registers, so larger modes replicate them.
  _applyChrSetB() {
    if (this.nes.rom.vromCount === 0) return;
    switch (this.chrMode) {
      case 0:
        this.load8kVromBank((this.chrBankB[3] & 255) * 2, 0);
        break;
      case 1:
        this.loadVromBank(this.chrBankB[3] & 255, 0);
        this.loadVromBank(this.chrBankB[3] & 255, 4096);
        break;
      case 2:
        this.load2kVromBank(this.chrBankB[1] & 511, 0);
        this.load2kVromBank(this.chrBankB[3] & 511, 2048);
        this.load2kVromBank(this.chrBankB[1] & 511, 4096);
        this.load2kVromBank(this.chrBankB[3] & 511, 6144);
        break;
      case 3:
      default:
        for (let i = 0; i < 4; i++) {
          this.load1kVromBank(this.chrBankB[i] & 1023, i * 1024);
          this.load1kVromBank(this.chrBankB[i] & 1023, (i + 4) * 1024);
        }
        break;
    }
  }
  // --- Nametable Synchronization ---
  // Configure the PPU's vramMirrorTable AND internal NameTable objects to
  // reflect the MMC5's nametable mapping. Each of the 4 nametable slots
  // ($2000/$2400/$2800/$2C00) can be mapped to:
  //   0: NES CIRAM page A ($2000)
  //   1: NES CIRAM page B ($2400)
  //   2: ExRAM (internal 1KB, stored at $2800 in VRAM)
  //   3: Fill mode (stored at $2C00 in VRAM)
  //
  // IMPORTANT: The PPU uses TWO parallel data structures for nametables:
  //   1. vramMem[] + vramMirrorTable[] — raw bytes, for $2007 VRAM reads
  //   2. nameTable[0-3] + ntable1[0-3] — parsed tile/attrib, for rendering
  // We must update BOTH so the renderer sees the correct nametable data.
  // See https://www.nesdev.org/wiki/MMC5#Nametable_mapping
  _syncNametables() {
    let ppu = this.nes.ppu;
    let fillAttrByte = this.fillAttr | this.fillAttr << 2 | this.fillAttr << 4 | this.fillAttr << 6;
    for (let i = 0; i < 960; i++) {
      ppu.vramMem[11264 + i] = this.fillTile;
    }
    for (let i = 960; i < 1024; i++) {
      ppu.vramMem[11264 + i] = fillAttrByte;
    }
    if (this.exramMode >= 2) {
      for (let i = 0; i < 1024; i++) {
        ppu.vramMem[10240 + i] = 0;
      }
    } else {
      copyArrayElements(this.exram, 0, ppu.vramMem, 10240, 1024);
    }
    const sourceBase = [8192, 9216, 10240, 11264];
    for (let nt = 0; nt < 4; nt++) {
      let logicalBase = 8192 + nt * 1024;
      let physBase = sourceBase[this.ntMapping[nt]];
      ppu.defineMirrorRegion(logicalBase, physBase, 1024);
    }
    ppu.defineMirrorRegion(12288, 8192, 3840);
    for (let nt = 0; nt < 4; nt++) {
      ppu.ntable1[nt] = this.ntMapping[nt];
    }
    this._populateNameTable(2, 10240);
    this._populateNameTable(3, 11264);
  }
  // Populate a NameTable object from a 1KB region of vramMem.
  // The first 960 bytes are tile indices, the next 64 are attribute table bytes.
  _populateNameTable(ntIndex, vramBase) {
    let ppu = this.nes.ppu;
    let nt = ppu.nameTable[ntIndex];
    for (let i = 0; i < 960; i++) {
      nt.tile[i] = ppu.vramMem[vramBase + i];
    }
    for (let i = 0; i < 64; i++) {
      nt.writeAttrib(i, ppu.vramMem[vramBase + 960 + i]);
    }
  }
  // Sync a single ExRAM byte to both the VRAM copy at $2800 and NameTable 2.
  // Called when ExRAM is written via $5C00-$5FFF in modes 0/1.
  _syncExramToVram(exAddr) {
    if (this.exramMode < 2) {
      let ppu = this.nes.ppu;
      ppu.vramMem[10240 + exAddr] = this.exram[exAddr];
      if (exAddr < 960) {
        ppu.nameTable[2].tile[exAddr] = this.exram[exAddr];
      } else if (exAddr < 1024) {
        ppu.nameTable[2].writeAttrib(exAddr - 960, this.exram[exAddr]);
      }
    }
  }
  // --- Expansion Audio ---
  // Write to a pulse channel register. Layout matches the NES APU square channels
  // ($4000-$4003) except that $5001/$5005 (sweep) has no effect on MMC5 pulses.
  _writePulse(pulse, reg, value) {
    switch (reg) {
      case 0:
        pulse.dutyCycle = value >> 6 & 3;
        pulse.lengthHalt = (value & 32) !== 0;
        pulse.constantVolume = (value & 16) !== 0;
        pulse.volume = value & 15;
        break;
      case 1:
        break;
      case 2:
        pulse.timer = pulse.timer & 1792 | value;
        break;
      case 3:
        pulse.timer = pulse.timer & 255 | (value & 7) << 8;
        if (pulse.enabled) {
          pulse.lengthCounter = this.nes.papu.getLengthMax(value);
        }
        pulse.envelopeStart = true;
        pulse.sequencePos = 0;
        break;
    }
  }
  // --- Scanline IRQ Counter ---
  // Called by the PPU once per scanline when BG or sprites are enabled.
  // The PPU calls this at scanline 20 (pre-render) and scanlines 21-260 (visible).
  // The MMC5 uses an up-counter that resets when entering rendering and increments
  // each scanline, firing an IRQ when it matches the target value in $5203.
  // See https://www.nesdev.org/wiki/MMC5#Scanline_detection_and_scanline_IRQ
  clockIrqCounter() {
    let scanline = this.nes.ppu.scanline;
    if (scanline === 20) {
      this.inFrame = true;
      this.irqCounter = 0;
      return;
    }
    this.irqCounter++;
    if (this.irqTarget !== 0 && this.irqCounter === this.irqTarget) {
      this.irqPending = true;
      if (this.irqEnabled) {
        this.nes.cpu.requestIrq(this.nes.cpu.IRQ_NORMAL);
      }
    }
    if ((this.irqCounter & 3) === 0) {
      this._clockPulseLengthCounter(this.pulse1);
      this._clockPulseLengthCounter(this.pulse2);
    }
  }
  // Decrement a pulse channel's length counter if it's active and not halted.
  _clockPulseLengthCounter(pulse) {
    if (pulse.enabled && !pulse.lengthHalt && pulse.lengthCounter > 0) {
      pulse.lengthCounter--;
    }
  }
  // --- CHR Bank Switching for Sprite/BG Phases ---
  // The MMC5 uses dual CHR bank sets in 8x16 sprite mode ($2000 bit 5 = 1):
  //   - Bank set A ($5120-$5127) is used for sprite pattern fetches
  //   - Bank set B ($5128-$512B) is used for background pattern fetches
  // In 8x8 sprite mode, only bank set A is used for all fetches.
  // The PPU calls these hooks before each rendering phase so we can swap
  // the pattern table data in the ptTile cache.
  // See https://www.nesdev.org/wiki/MMC5#CHR_banking
  onBgRender() {
    if (this.nes.ppu.f_spriteSize === 1 && this._chrBankTarget !== 1) {
      this._applyChrSetB();
      this._chrBankTarget = 1;
      this.nes.ppu.validTileData = false;
    }
  }
  onSpriteRender() {
    if (this.nes.ppu.f_spriteSize === 1 && this._chrBankTarget !== 0) {
      this._applyChrSetA();
      this._chrBankTarget = 0;
    }
  }
  // Look up a sprite pattern tile from Set A's VROM banks directly.
  // In 8x16 mode, ptTile may have BG data (Set B) during BG rendering,
  // but sprite 0 hit detection needs Set A data. This method reads from
  // the pre-decoded VROM tile cache without modifying ptTile or calling
  // load*VromBank (which would trigger triggerRendering).
  // In 8x8 mode, ptTile already has Set A data from _syncChr(), so we
  // just return from ptTile directly.
  // See FCEUX's mmc5_PPURead() which uses separate MMC5SPRVPage/MMC5BGVPage
  // arrays instead of copying banks back and forth.
  getSpritePatternTile(index) {
    if (this.nes.ppu.f_spriteSize !== 1 || this.nes.rom.vromCount === 0) {
      return this.nes.ppu.ptTile[index];
    }
    let vromCount = this.nes.rom.vromCount;
    let vromTile = this.nes.rom.vromTile;
    switch (this.chrMode) {
      case 0: {
        let bank4kStart = (this.chrBankA[7] & 255) * 2;
        let half = index >= 256 ? 1 : 0;
        let bank4k = (bank4kStart + half) % vromCount;
        return vromTile[bank4k][index - half * 256];
      }
      case 1: {
        let bank4k;
        if (index < 256) {
          bank4k = (this.chrBankA[3] & 255) % vromCount;
        } else {
          bank4k = (this.chrBankA[7] & 255) % vromCount;
        }
        return vromTile[bank4k][index % 256];
      }
      case 2: {
        let regIndex = [1, 3, 5, 7];
        let slot = index >> 7;
        let tileInSlot = index & 127;
        let bank2k = this.chrBankA[regIndex[slot]] & 511;
        let bank4k = Math.floor(bank2k / 2) % vromCount;
        return vromTile[bank4k][(bank2k % 2 << 7) + tileInSlot];
      }
      case 3:
      default: {
        let slot = index >> 6;
        let tileInSlot = index & 63;
        let bank1k = this.chrBankA[slot] & 1023;
        let bank4k = Math.floor(bank1k / 4) % vromCount;
        return vromTile[bank4k][(bank1k % 4 << 6) + tileInSlot];
      }
    }
  }
  // ExRAM mode 1 (extended attributes): per-tile CHR bank and palette override.
  // Each byte in ExRAM at $5C00-$5FFF corresponds to a nametable tile position:
  //   Bits 5-0: 4KB CHR bank number (combined with $5130 upper bits)
  //   Bits 7-6: Palette/attribute number for this tile
  // This replaces both the normal CHR bank set B and the attribute table for
  // background tiles, allowing each tile to independently select from up to
  // 16,384 unique background tiles. Used by Castlevania III for detailed BGs.
  // See https://www.nesdev.org/wiki/MMC5#Extended_RAM
  getBgTileData(baseTile, tileIndex, ht, vt) {
    if (this.exramMode !== 1 || this.nes.rom.vromCount === 0) return null;
    let exAddr = vt * 32 + ht;
    let exByte = this.exram[exAddr];
    let chrBank4k = exByte & 63 | this.chrUpperBits << 6;
    let bank4k = chrBank4k % this.nes.rom.vromCount;
    let tile = this.nes.rom.vromTile[bank4k][tileIndex];
    if (!tile) return null;
    let attrib = (exByte >> 6 & 3) << 2;
    return { tile, attrib };
  }
  // --- ROM Loading ---
  loadROM() {
    if (!this.nes.rom.valid) {
      throw new Error("MMC5: Invalid ROM! Unable to load.");
    }
    this.prgBankReg[4] = 255;
    this._syncPrg();
    this.loadCHRROM();
    this.loadBatteryRam();
    this._syncNametables();
    this.nes.cpu.requestIrq(this.nes.cpu.IRQ_RESET);
  }
  // --- Save State Support ---
  toJSON() {
    let s = super.toJSON();
    s.prgMode = this.prgMode;
    s.prgBankReg = Array.from(this.prgBankReg);
    s.prgRam = Array.from(this.prgRam);
    s.prgRamProtectA = this.prgRamProtectA;
    s.prgRamProtectB = this.prgRamProtectB;
    s.chrMode = this.chrMode;
    s.chrBankA = Array.from(this.chrBankA);
    s.chrBankB = Array.from(this.chrBankB);
    s.chrUpperBits = this.chrUpperBits;
    s.lastChrWrite = this.lastChrWrite;
    s.ntMapping = Array.from(this.ntMapping);
    s.exramMode = this.exramMode;
    s.exram = Array.from(this.exram);
    s.fillTile = this.fillTile;
    s.fillAttr = this.fillAttr;
    s.irqTarget = this.irqTarget;
    s.irqEnabled = this.irqEnabled;
    s.irqPending = this.irqPending;
    s.inFrame = this.inFrame;
    s.irqCounter = this.irqCounter;
    s.multA = this.multA;
    s.multB = this.multB;
    s.splitEnabled = this.splitEnabled;
    s.splitRight = this.splitRight;
    s.splitTile = this.splitTile;
    s.splitScroll = this.splitScroll;
    s.splitPage = this.splitPage;
    s.pcmValue = this.pcmValue;
    s.pcmReadMode = this.pcmReadMode;
    s.pcmIrqEnabled = this.pcmIrqEnabled;
    s.audioEnabled = this.audioEnabled;
    s.pulse1 = Object.assign({}, this.pulse1);
    s.pulse2 = Object.assign({}, this.pulse2);
    return s;
  }
  fromJSON(s) {
    super.fromJSON(s);
    this.prgMode = s.prgMode;
    this.prgBankReg = new Uint8Array(s.prgBankReg);
    this.prgRam = new Uint8Array(s.prgRam);
    this.prgRamProtectA = s.prgRamProtectA;
    this.prgRamProtectB = s.prgRamProtectB;
    this.chrMode = s.chrMode;
    this.chrBankA = new Uint16Array(s.chrBankA);
    this.chrBankB = new Uint16Array(s.chrBankB);
    this.chrUpperBits = s.chrUpperBits;
    this.lastChrWrite = s.lastChrWrite;
    this.ntMapping = new Uint8Array(s.ntMapping);
    this.exramMode = s.exramMode;
    this.bgTileOverride = this.exramMode === 1;
    this.exram = new Uint8Array(s.exram);
    this.fillTile = s.fillTile;
    this.fillAttr = s.fillAttr;
    this.irqTarget = s.irqTarget;
    this.irqEnabled = s.irqEnabled;
    this.irqPending = s.irqPending;
    this.inFrame = s.inFrame;
    this.irqCounter = s.irqCounter;
    this.multA = s.multA;
    this.multB = s.multB;
    this.splitEnabled = s.splitEnabled;
    this.splitRight = s.splitRight;
    this.splitTile = s.splitTile;
    this.splitScroll = s.splitScroll;
    this.splitPage = s.splitPage;
    this.pcmValue = s.pcmValue;
    this.pcmReadMode = s.pcmReadMode;
    this.pcmIrqEnabled = s.pcmIrqEnabled;
    this.audioEnabled = s.audioEnabled;
    if (s.pulse1) this.pulse1 = Object.assign(this._initPulse(), s.pulse1);
    if (s.pulse2) this.pulse2 = Object.assign(this._initPulse(), s.pulse2);
    this._syncPrg();
    this._syncChr();
    this._syncNametables();
  }
};
__publicField(Mapper5, "mapperName", "MMC5");
var mapper5_default = Mapper5;

// ../../../tmp/cores/jsnes/src/mappers/mapper7.js
var Mapper7 = class extends mapper0_default {
  constructor(nes) {
    super(nes);
  }
  write(address, value) {
    if (address < 32768) {
      super.write(address, value);
    } else {
      this.load32kRomBank(value & 7, 32768);
      if (value & 16) {
        this.nes.ppu.setMirroring(this.nes.rom.SINGLESCREEN_MIRRORING2);
      } else {
        this.nes.ppu.setMirroring(this.nes.rom.SINGLESCREEN_MIRRORING);
      }
    }
  }
  loadROM() {
    if (!this.nes.rom.valid) {
      throw new Error("AOROM: Invalid ROM! Unable to load.");
    }
    this.loadPRGROM();
    this.loadCHRROM();
    this.nes.cpu.requestIrq(this.nes.cpu.IRQ_RESET);
  }
};
__publicField(Mapper7, "mapperName", "AxROM");
var mapper7_default = Mapper7;

// ../../../tmp/cores/jsnes/src/mappers/mapper9.js
var Mapper9 = class extends mapper0_default {
  constructor(nes) {
    super(nes);
    this.prgBank = 0;
    this.chrBankFD0 = 0;
    this.chrBankFE0 = 0;
    this.chrBankFD1 = 0;
    this.chrBankFE1 = 0;
    this.latch0 = 254;
    this.latch1 = 254;
  }
  write(address, value) {
    if (address < 32768) {
      super.write(address, value);
      return;
    }
    switch (address & 61440) {
      case 40960:
        this.prgBank = value & 15;
        this.load8kRomBank(this.prgBank, 32768);
        break;
      case 45056:
        this.chrBankFD0 = value & 31;
        this._updateChr0();
        break;
      case 49152:
        this.chrBankFE0 = value & 31;
        this._updateChr0();
        break;
      case 53248:
        this.chrBankFD1 = value & 31;
        this._updateChr1();
        break;
      case 57344:
        this.chrBankFE1 = value & 31;
        this._updateChr1();
        break;
      case 61440:
        if (value & 1) {
          this.nes.ppu.setMirroring(this.nes.rom.HORIZONTAL_MIRRORING);
        } else {
          this.nes.ppu.setMirroring(this.nes.rom.VERTICAL_MIRRORING);
        }
        break;
    }
  }
  // Load the correct CHR bank into $0000 based on latch0 state.
  _updateChr0() {
    let bank = this.latch0 === 253 ? this.chrBankFD0 : this.chrBankFE0;
    this.loadVromBank(bank, 0);
  }
  // Load the correct CHR bank into $1000 based on latch1 state.
  _updateChr1() {
    let bank = this.latch1 === 253 ? this.chrBankFD1 : this.chrBankFE1;
    this.loadVromBank(bank, 4096);
  }
  // Called by the PPU when pattern table memory is accessed.
  // Updates the CHR latches based on the tile being fetched.
  // The latch switches AFTER the data has been read, so the
  // tile at $FD/$FE itself is rendered with the old bank.
  // See https://www.nesdev.org/wiki/MMC2#Latch_0_($0000-$0FFF)
  latchAccess(address) {
    if (address === 4056) {
      if (this.latch0 !== 253) {
        this.latch0 = 253;
        this._updateChr0();
      }
    } else if (address === 4072) {
      if (this.latch0 !== 254) {
        this.latch0 = 254;
        this._updateChr0();
      }
    } else if (address >= 8152 && address <= 8159) {
      if (this.latch1 !== 253) {
        this.latch1 = 253;
        this._updateChr1();
      }
    } else if (address >= 8168 && address <= 8175) {
      if (this.latch1 !== 254) {
        this.latch1 = 254;
        this._updateChr1();
      }
    }
  }
  loadROM() {
    if (!this.nes.rom.valid) {
      throw new Error("MMC2: Invalid ROM! Unable to load.");
    }
    this.load8kRomBank(0, 32768);
    let lastBank8k = (this.nes.rom.romCount - 1) * 2 + 1;
    this.load8kRomBank(lastBank8k - 2, 40960);
    this.load8kRomBank(lastBank8k - 1, 49152);
    this.load8kRomBank(lastBank8k, 57344);
    this.loadCHRROM();
    this.loadBatteryRam();
    this.nes.cpu.requestIrq(this.nes.cpu.IRQ_RESET);
  }
  toJSON() {
    let s = super.toJSON();
    s.prgBank = this.prgBank;
    s.chrBankFD0 = this.chrBankFD0;
    s.chrBankFE0 = this.chrBankFE0;
    s.chrBankFD1 = this.chrBankFD1;
    s.chrBankFE1 = this.chrBankFE1;
    s.latch0 = this.latch0;
    s.latch1 = this.latch1;
    return s;
  }
  fromJSON(s) {
    super.fromJSON(s);
    this.prgBank = s.prgBank;
    this.chrBankFD0 = s.chrBankFD0;
    this.chrBankFE0 = s.chrBankFE0;
    this.chrBankFD1 = s.chrBankFD1;
    this.chrBankFE1 = s.chrBankFE1;
    this.latch0 = s.latch0;
    this.latch1 = s.latch1;
  }
};
__publicField(Mapper9, "mapperName", "MMC2");
var mapper9_default = Mapper9;

// ../../../tmp/cores/jsnes/src/mappers/mapper11.js
var Mapper11 = class extends mapper0_default {
  constructor(nes) {
    super(nes);
  }
  write(address, value) {
    if (address < 32768) {
      super.write(address, value);
      return;
    } else {
      let prgbank1 = (value & 15) * 2 % this.nes.rom.romCount;
      let prgbank2 = ((value & 15) * 2 + 1) % this.nes.rom.romCount;
      this.loadRomBank(prgbank1, 32768);
      this.loadRomBank(prgbank2, 49152);
      if (this.nes.rom.vromCount > 0) {
        let bank = (value >> 4) * 2 % this.nes.rom.vromCount;
        this.loadVromBank(bank, 0);
        this.loadVromBank(bank + 1, 4096);
      }
    }
  }
};
__publicField(Mapper11, "mapperName", "Color Dreams");
var mapper11_default = Mapper11;

// ../../../tmp/cores/jsnes/src/mappers/mapper34.js
var Mapper34 = class extends mapper0_default {
  constructor(nes) {
    super(nes);
  }
  write(address, value) {
    if (address < 32768) {
      super.write(address, value);
      return;
    } else {
      this.load32kRomBank(value, 32768);
    }
  }
};
__publicField(Mapper34, "mapperName", "BNROM");
var mapper34_default = Mapper34;

// ../../../tmp/cores/jsnes/src/mappers/mapper38.js
var Mapper38 = class extends mapper0_default {
  constructor(nes) {
    super(nes);
  }
  write(address, value) {
    if (address < 28672 || address > 32767) {
      super.write(address, value);
      return;
    } else {
      this.load32kRomBank(value & 3, 32768);
      this.load8kVromBank((value >> 2 & 3) * 2, 0);
    }
  }
};
__publicField(Mapper38, "mapperName", "PCI556");
var mapper38_default = Mapper38;

// ../../../tmp/cores/jsnes/src/mappers/mapper66.js
var Mapper66 = class extends mapper0_default {
  constructor(nes) {
    super(nes);
  }
  write(address, value) {
    if (address < 32768) {
      super.write(address, value);
      return;
    } else {
      this.load32kRomBank(value >> 4 & 3, 32768);
      this.load8kVromBank((value & 3) * 2, 0);
    }
  }
};
__publicField(Mapper66, "mapperName", "GxROM");
var mapper66_default = Mapper66;

// ../../../tmp/cores/jsnes/src/mappers/mapper71.js
var Mapper71 = class extends mapper0_default {
  constructor(nes) {
    super(nes);
  }
  write(address, value) {
    if (address < 32768) {
      super.write(address, value);
      return;
    }
    if (address >= 36864 && address < 40960) {
      if (value & 16) {
        this.nes.ppu.setMirroring(this.nes.rom.SINGLESCREEN_MIRRORING2);
      } else {
        this.nes.ppu.setMirroring(this.nes.rom.SINGLESCREEN_MIRRORING);
      }
    } else if (address >= 49152) {
      this.loadRomBank(value & 15, 32768);
    }
  }
  loadROM() {
    if (!this.nes.rom.valid) {
      throw new Error("Mapper 71: Invalid ROM! Unable to load.");
    }
    this.loadRomBank(0, 32768);
    this.loadRomBank(this.nes.rom.romCount - 1, 49152);
    this.loadCHRROM();
    this.nes.cpu.requestIrq(this.nes.cpu.IRQ_RESET);
  }
};
__publicField(Mapper71, "mapperName", "Camerica");
var mapper71_default = Mapper71;

// ../../../tmp/cores/jsnes/src/mappers/mapper79.js
var Mapper79 = class extends mapper0_default {
  constructor(nes) {
    super(nes);
  }
  write(address, value) {
    if ((address & 57600) === 16640) {
      this.load32kRomBank(value >> 3 & 1, 32768);
      this.load8kVromBank((value & 7) * 2, 0);
    }
    super.write(address, value);
  }
};
__publicField(Mapper79, "mapperName", "NINA-03/NINA-06");
var mapper79_default = Mapper79;

// ../../../tmp/cores/jsnes/src/mappers/mapper94.js
var Mapper94 = class extends mapper0_default {
  constructor(nes) {
    super(nes);
  }
  write(address, value) {
    if (address < 32768) {
      super.write(address, value);
      return;
    } else {
      this.loadRomBank(value >> 2, 32768);
    }
  }
  loadROM() {
    if (!this.nes.rom.valid) {
      throw new Error("UN1ROM: Invalid ROM! Unable to load.");
    }
    this.loadRomBank(0, 32768);
    this.loadRomBank(this.nes.rom.romCount - 1, 49152);
    this.loadCHRROM();
    this.nes.cpu.requestIrq(this.nes.cpu.IRQ_RESET);
  }
};
__publicField(Mapper94, "mapperName", "UN1ROM");
var mapper94_default = Mapper94;

// ../../../tmp/cores/jsnes/src/mappers/mapper118.js
var Mapper118 = class extends mapper4_default {
  constructor(nes) {
    super(nes);
    this.chrRegs = [0, 0, 0, 0, 0, 0];
  }
  write(address, value) {
    if (address === 40960) {
      return;
    }
    super.write(address, value);
    if (address === 32768) {
      this.updateNametableMirroring();
    }
  }
  executeCommand(cmd, arg) {
    if (cmd <= 5) {
      this.chrRegs[cmd] = arg;
      super.executeCommand(cmd, arg & 127);
      this.updateNametableMirroring();
    } else {
      super.executeCommand(cmd, arg);
    }
  }
  // Update nametable mirroring based on bit 7 of CHR register values.
  // The MMC3's CHR banking ignores A13, so pattern table addresses ($0xxx)
  // and nametable addresses ($2xxx) use the same bank selection. CHR A17
  // (bit 7) is wired to CIRAM A10 on TxSROM boards.
  //
  // When chrAddressSelect=0: R0/R1 (2KB banks) are at $0000-$0FFF, so they
  //   control nametables: R0 bit 7 → NT0+NT1, R1 bit 7 → NT2+NT3
  // When chrAddressSelect=1: R2-R5 (1KB banks) are at $0000-$0FFF, so they
  //   control individual nametables: R2→NT0, R3→NT1, R4→NT2, R5→NT3
  updateNametableMirroring() {
    let ppu = this.nes.ppu;
    if (this.chrAddressSelect === 0) {
      let nt01 = this.chrRegs[0] >> 7 & 1;
      let nt23 = this.chrRegs[1] >> 7 & 1;
      ppu.ntable1[0] = nt01;
      ppu.ntable1[1] = nt01;
      ppu.ntable1[2] = nt23;
      ppu.ntable1[3] = nt23;
    } else {
      ppu.ntable1[0] = this.chrRegs[2] >> 7 & 1;
      ppu.ntable1[1] = this.chrRegs[3] >> 7 & 1;
      ppu.ntable1[2] = this.chrRegs[4] >> 7 & 1;
      ppu.ntable1[3] = this.chrRegs[5] >> 7 & 1;
    }
    for (let i = 0; i < 4; i++) {
      let source = 8192 + i * 1024;
      let target = 8192 + ppu.ntable1[i] * 1024;
      ppu.defineMirrorRegion(source, target, 1024);
    }
    ppu.currentMirroring = -1;
  }
  loadROM() {
    super.loadROM();
    this.updateNametableMirroring();
  }
  toJSON() {
    let s = super.toJSON();
    s.chrRegs = this.chrRegs.slice();
    return s;
  }
  fromJSON(s) {
    super.fromJSON(s);
    this.chrRegs = s.chrRegs;
    this.updateNametableMirroring();
  }
};
__publicField(Mapper118, "mapperName", "TxSROM");
var mapper118_default = Mapper118;

// ../../../tmp/cores/jsnes/src/mappers/mapper119.js
var Mapper119 = class extends mapper4_default {
  constructor(nes) {
    super(nes);
    this.chrRam = new Uint8Array(8192);
    this.chrRamTiles = new Array(8);
    for (let i = 0; i < 8; i++) {
      this.chrRamTiles[i] = new Array(64);
      for (let j = 0; j < 64; j++) {
        this.chrRamTiles[i][j] = new tile_default();
      }
    }
    this.chrRamSlots = [-1, -1, -1, -1, -1, -1, -1, -1];
  }
  executeCommand(cmd, arg) {
    switch (cmd) {
      case mapper4_default.CMD_SEL_2_1K_VROM_0000: {
        let base = this.chrAddressSelect === 0 ? 0 : 4096;
        if (arg & 64) {
          let bank = arg & 6;
          this.load1kChrRamBank(bank, base);
          this.load1kChrRamBank(bank + 1, base + 1024);
        } else {
          let bank = arg & 63;
          this.saveChrRamSlot(base);
          this.saveChrRamSlot(base + 1024);
          this.chrRamSlots[base >> 10] = -1;
          this.chrRamSlots[(base >> 10) + 1] = -1;
          this.load1kVromBank(bank, base);
          this.load1kVromBank(bank + 1, base + 1024);
        }
        break;
      }
      case mapper4_default.CMD_SEL_2_1K_VROM_0800: {
        let base = this.chrAddressSelect === 0 ? 2048 : 6144;
        if (arg & 64) {
          let bank = arg & 6;
          this.load1kChrRamBank(bank, base);
          this.load1kChrRamBank(bank + 1, base + 1024);
        } else {
          let bank = arg & 63;
          this.saveChrRamSlot(base);
          this.saveChrRamSlot(base + 1024);
          this.chrRamSlots[base >> 10] = -1;
          this.chrRamSlots[(base >> 10) + 1] = -1;
          this.load1kVromBank(bank, base);
          this.load1kVromBank(bank + 1, base + 1024);
        }
        break;
      }
      case mapper4_default.CMD_SEL_1K_VROM_1000: {
        let base = this.chrAddressSelect === 0 ? 4096 : 0;
        if (arg & 64) {
          this.load1kChrRamBank(arg & 7, base);
        } else {
          this.saveChrRamSlot(base);
          this.chrRamSlots[base >> 10] = -1;
          this.load1kVromBank(arg & 63, base);
        }
        break;
      }
      case mapper4_default.CMD_SEL_1K_VROM_1400: {
        let base = this.chrAddressSelect === 0 ? 5120 : 1024;
        if (arg & 64) {
          this.load1kChrRamBank(arg & 7, base);
        } else {
          this.saveChrRamSlot(base);
          this.chrRamSlots[base >> 10] = -1;
          this.load1kVromBank(arg & 63, base);
        }
        break;
      }
      case mapper4_default.CMD_SEL_1K_VROM_1800: {
        let base = this.chrAddressSelect === 0 ? 6144 : 2048;
        if (arg & 64) {
          this.load1kChrRamBank(arg & 7, base);
        } else {
          this.saveChrRamSlot(base);
          this.chrRamSlots[base >> 10] = -1;
          this.load1kVromBank(arg & 63, base);
        }
        break;
      }
      case mapper4_default.CMD_SEL_1K_VROM_1C00: {
        let base = this.chrAddressSelect === 0 ? 7168 : 3072;
        if (arg & 64) {
          this.load1kChrRamBank(arg & 7, base);
        } else {
          this.saveChrRamSlot(base);
          this.chrRamSlots[base >> 10] = -1;
          this.load1kVromBank(arg & 63, base);
        }
        break;
      }
      default:
        super.executeCommand(cmd, arg);
    }
  }
  // Save the current vramMem content of a 1KB PPU slot back to chrRam.
  // This must be called before overwriting a slot that has CHR RAM mapped,
  // so that any PPU $2007 writes to that region are preserved.
  saveChrRamSlot(address) {
    let slot = address >> 10;
    let bank = this.chrRamSlots[slot];
    if (bank === -1) return;
    copyArrayElements(
      this.nes.ppu.vramMem,
      slot << 10,
      this.chrRam,
      bank * 1024,
      1024
    );
  }
  // Load a 1KB CHR RAM bank into the PPU pattern table at the given address.
  load1kChrRamBank(bank, address) {
    this.nes.ppu.triggerRendering();
    bank &= 7;
    this.saveChrRamSlot(address);
    let slot = address >> 10;
    this.chrRamSlots[slot] = bank;
    let srcOffset = bank * 1024;
    copyArrayElements(
      this.chrRam,
      srcOffset,
      this.nes.ppu.vramMem,
      address,
      1024
    );
    this.rebuildChrRamTiles(bank);
    let baseIndex = address >> 4;
    for (let i = 0; i < 64; i++) {
      this.nes.ppu.ptTile[baseIndex + i] = this.chrRamTiles[bank][i];
    }
  }
  // Rebuild the pre-decoded Tile objects for a CHR RAM bank from raw bytes.
  rebuildChrRamTiles(bank) {
    let base = bank * 1024;
    for (let i = 0; i < 1024; i++) {
      let tileIndex = i >> 4;
      let leftOver = i % 16;
      if (leftOver < 8) {
        this.chrRamTiles[bank][tileIndex].setScanline(
          leftOver,
          this.chrRam[base + i],
          this.chrRam[base + i + 8]
        );
      } else {
        this.chrRamTiles[bank][tileIndex].setScanline(
          leftOver - 8,
          this.chrRam[base + i - 8],
          this.chrRam[base + i]
        );
      }
    }
  }
  // Allow PPU writes to pattern table addresses that are mapped to CHR RAM.
  canWriteChr(address) {
    if (address >= 8192) return false;
    return this.chrRamSlots[address >> 10] !== -1;
  }
  toJSON() {
    for (let slot = 0; slot < 8; slot++) {
      this.saveChrRamSlot(slot << 10);
    }
    let s = super.toJSON();
    s.chrRam = Array.from(this.chrRam);
    s.chrRamSlots = this.chrRamSlots.slice();
    return s;
  }
  fromJSON(s) {
    super.fromJSON(s);
    this.chrRam = new Uint8Array(s.chrRam);
    this.chrRamSlots = s.chrRamSlots;
    for (let bank = 0; bank < 8; bank++) {
      this.rebuildChrRamTiles(bank);
    }
    for (let slot = 0; slot < 8; slot++) {
      let bank = this.chrRamSlots[slot];
      if (bank !== -1) {
        let baseIndex = slot << 10 >> 4;
        for (let i = 0; i < 64; i++) {
          this.nes.ppu.ptTile[baseIndex + i] = this.chrRamTiles[bank][i];
        }
      }
    }
  }
};
__publicField(Mapper119, "mapperName", "TQROM");
var mapper119_default = Mapper119;

// ../../../tmp/cores/jsnes/src/mappers/mapper140.js
var Mapper140 = class extends mapper0_default {
  constructor(nes) {
    super(nes);
  }
  write(address, value) {
    if (address < 24576 || address > 32767) {
      super.write(address, value);
      return;
    } else {
      this.load32kRomBank(value >> 4 & 3, 32768);
      this.load8kVromBank((value & 15) * 2, 0);
    }
  }
};
__publicField(Mapper140, "mapperName", "Jaleco JF-11/JF-14");
var mapper140_default = Mapper140;

// ../../../tmp/cores/jsnes/src/mappers/mapper180.js
var Mapper180 = class extends mapper0_default {
  constructor(nes) {
    super(nes);
  }
  write(address, value) {
    if (address < 32768) {
      super.write(address, value);
      return;
    } else {
      this.loadRomBank(value, 49152);
    }
  }
  loadROM() {
    if (!this.nes.rom.valid) {
      throw new Error("Mapper 180: Invalid ROM! Unable to load.");
    }
    this.loadRomBank(0, 32768);
    this.loadRomBank(0, 49152);
    this.loadCHRROM();
    this.nes.cpu.requestIrq(this.nes.cpu.IRQ_RESET);
  }
};
__publicField(Mapper180, "mapperName", "UNROM (Crazy Climber)");
var mapper180_default = Mapper180;

// ../../../tmp/cores/jsnes/src/mappers/mapper240.js
var Mapper240 = class extends mapper0_default {
  constructor(nes) {
    super(nes);
  }
  write(address, value) {
    if (address < 16416 || address > 24575) {
      super.write(address, value);
      return;
    } else {
      this.load32kRomBank(value >> 4 & 3, 32768);
      this.load8kVromBank((value & 15) * 2, 0);
    }
  }
};
__publicField(Mapper240, "mapperName", "Mapper 240");
var mapper240_default = Mapper240;

// ../../../tmp/cores/jsnes/src/mappers/mapper241.js
var Mapper241 = class extends mapper0_default {
  constructor(nes) {
    super(nes);
  }
  write(address, value) {
    if (address < 32768) {
      super.write(address, value);
      return;
    } else {
      this.load32kRomBank(value, 32768);
    }
  }
};
__publicField(Mapper241, "mapperName", "BxROM (Mapper 241)");
var mapper241_default = Mapper241;

// ../../../tmp/cores/jsnes/src/mappers/index.js
var mappers_default = {
  0: mapper0_default,
  1: mapper1_default,
  2: mapper2_default,
  3: mapper3_default,
  4: mapper4_default,
  5: mapper5_default,
  7: mapper7_default,
  9: mapper9_default,
  11: mapper11_default,
  34: mapper34_default,
  38: mapper38_default,
  66: mapper66_default,
  71: mapper71_default,
  79: mapper79_default,
  94: mapper94_default,
  118: mapper118_default,
  119: mapper119_default,
  140: mapper140_default,
  180: mapper180_default,
  240: mapper240_default,
  241: mapper241_default
};

// ../../../tmp/cores/jsnes/src/rom.js
var ROM = class _ROM {
  constructor(nes) {
    // Mirroring types (instance properties so they're accessible via
    // this.nes.rom.HORIZONTAL_MIRRORING etc. in PPU and mappers):
    __publicField(this, "VERTICAL_MIRRORING", 0);
    __publicField(this, "HORIZONTAL_MIRRORING", 1);
    __publicField(this, "FOURSCREEN_MIRRORING", 2);
    __publicField(this, "SINGLESCREEN_MIRRORING", 3);
    __publicField(this, "SINGLESCREEN_MIRRORING2", 4);
    __publicField(this, "SINGLESCREEN_MIRRORING3", 5);
    __publicField(this, "SINGLESCREEN_MIRRORING4", 6);
    __publicField(this, "CHRROM_MIRRORING", 7);
    this.nes = nes;
    this.valid = false;
  }
  load(data) {
    let i, j, v;
    if (data instanceof ArrayBuffer) {
      data = new Uint8Array(data);
    }
    const isTypedArray = ArrayBuffer.isView(data);
    if (isTypedArray) {
      if (data.length < 4 || data[0] !== 78 || data[1] !== 69 || data[2] !== 83 || data[3] !== 26) {
        throw new Error("Not a valid NES ROM.");
      }
    } else {
      if (!data.startsWith("NES")) {
        throw new Error("Not a valid NES ROM.");
      }
    }
    this.header = new Uint8Array(16);
    for (i = 0; i < 16; i++) {
      this.header[i] = isTypedArray ? data[i] : data.charCodeAt(i) & 255;
    }
    this.mirroring = (this.header[6] & 1) !== 0 ? 1 : 0;
    this.batteryRam = (this.header[6] & 2) !== 0;
    this.trainer = (this.header[6] & 4) !== 0;
    this.fourScreen = (this.header[6] & 8) !== 0;
    this.isNES2 = (this.header[7] & 12) === 8;
    if (this.isNES2) {
      this._loadNES2Header();
    } else {
      this._loadINES1Header();
    }
    this.rom = new Array(this.romCount);
    let offset = 16 + (this.trainer ? 512 : 0);
    for (i = 0; i < this.romCount; i++) {
      this.rom[i] = new Uint8Array(16384);
      for (j = 0; j < 16384; j++) {
        if (offset + j >= data.length) {
          break;
        }
        this.rom[i][j] = isTypedArray ? data[offset + j] : data.charCodeAt(offset + j) & 255;
      }
      offset += 16384;
    }
    this.vrom = new Array(this.vromCount);
    for (i = 0; i < this.vromCount; i++) {
      this.vrom[i] = new Uint8Array(4096);
      for (j = 0; j < 4096; j++) {
        if (offset + j >= data.length) {
          break;
        }
        this.vrom[i][j] = isTypedArray ? data[offset + j] : data.charCodeAt(offset + j) & 255;
      }
      offset += 4096;
    }
    this.vromTile = new Array(this.vromCount);
    for (i = 0; i < this.vromCount; i++) {
      this.vromTile[i] = new Array(256);
      for (j = 0; j < 256; j++) {
        this.vromTile[i][j] = new tile_default();
      }
    }
    let tileIndex;
    let leftOver;
    for (v = 0; v < this.vromCount; v++) {
      for (i = 0; i < 4096; i++) {
        tileIndex = i >> 4;
        leftOver = i % 16;
        if (leftOver < 8) {
          this.vromTile[v][tileIndex].setScanline(
            leftOver,
            this.vrom[v][i],
            this.vrom[v][i + 8]
          );
        } else {
          this.vromTile[v][tileIndex].setScanline(
            leftOver - 8,
            this.vrom[v][i - 8],
            this.vrom[v][i]
          );
        }
      }
    }
    this.valid = true;
  }
  // Parse iNES 1.0 header fields (bytes 4-15).
  _loadINES1Header() {
    this.romCount = this.header[4];
    this.vromCount = this.header[5] * 2;
    this.mapperType = this.header[6] >> 4 | this.header[7] & 240;
    let foundError = false;
    for (let i = 8; i < 16; i++) {
      if (this.header[i] !== 0) {
        foundError = true;
        break;
      }
    }
    if (foundError) {
      this.mapperType &= 15;
    }
    this.subMapper = 0;
    this.prgRamSize = 0;
    this.prgNvRamSize = 0;
    this.chrRamSize = 0;
    this.chrNvRamSize = 0;
    this.timingMode = 0;
    this.consoleType = 0;
  }
  // Parse NES 2.0 header fields (bytes 4-15).
  // https://www.nesdev.org/wiki/NES_2.0
  _loadNES2Header() {
    this.mapperType = this.header[6] >> 4 | this.header[7] & 240 | (this.header[8] & 15) << 8;
    this.subMapper = this.header[8] >> 4 & 15;
    const prgMsb = this.header[9] & 15;
    if (prgMsb === 15) {
      const e = this.header[4] >> 2 & 63;
      const m = this.header[4] & 3;
      this.romCount = Math.ceil(Math.pow(2, e) * (m * 2 + 1) / 16384);
    } else {
      this.romCount = prgMsb << 8 | this.header[4];
    }
    const chrMsb = this.header[9] >> 4 & 15;
    if (chrMsb === 15) {
      const e = this.header[5] >> 2 & 63;
      const m = this.header[5] & 3;
      this.vromCount = Math.ceil(Math.pow(2, e) * (m * 2 + 1) / 4096);
    } else {
      this.vromCount = (chrMsb << 8 | this.header[5]) * 2;
    }
    this.prgRamSize = _ROM._decodeRamSize(this.header[10] & 15);
    this.prgNvRamSize = _ROM._decodeRamSize(this.header[10] >> 4 & 15);
    this.chrRamSize = _ROM._decodeRamSize(this.header[11] & 15);
    this.chrNvRamSize = _ROM._decodeRamSize(this.header[11] >> 4 & 15);
    this.timingMode = this.header[12] & 3;
    this.consoleType = this.header[7] & 3;
  }
  // Decode NES 2.0 RAM shift-count encoding.
  // Value 0 means no RAM; otherwise size = 64 << value (in bytes).
  // https://www.nesdev.org/wiki/NES_2.0#PRG-(NV)RAM/EEPROM
  static _decodeRamSize(value) {
    if (value === 0) return 0;
    return 64 << value;
  }
  getMirroringType() {
    if (this.fourScreen) {
      return this.FOURSCREEN_MIRRORING;
    }
    if (this.mirroring === 0) {
      return this.HORIZONTAL_MIRRORING;
    }
    return this.VERTICAL_MIRRORING;
  }
  mapperSupported() {
    return typeof mappers_default[this.mapperType] !== "undefined";
  }
  createMapper() {
    if (this.mapperSupported()) {
      return new mappers_default[this.mapperType](this.nes);
    } else {
      throw new Error(`Unsupported mapper: ${this.mapperType}`);
    }
  }
};
var rom_default = ROM;

// ../../../tmp/cores/jsnes/src/nes.js
var SAVE_STATE_VERSION = 2;
var NES = class {
  constructor(opts) {
    // The frame loop. Runs CPU instructions until the PPU reaches the start
    // of VBlank. The CPU is cycle-stepped: every bus access it makes advances
    // the PPU (3 dots) and the APU (1 cycle), and DMA transfers happen inside
    // the CPU's read cycles, so all we need to do here is run instructions.
    __publicField(this, "frame", () => {
      if (this.crashed) {
        throw new Error(
          "Game has crashed. Call reset() or loadROM() to restart."
        );
      }
      this.controllers[1].clock();
      this.controllers[2].clock();
      this.ppu.startFrame();
      const cpu = this.cpu;
      const ppu = this.ppu;
      try {
        if (this.mmap === null) return;
        if (!ppu.frameEnded) cpu.emulate(true);
        ppu.frameEnded = false;
        this.papu.flushAudioOutput();
      } catch (e) {
        this.crashed = true;
        throw e;
      }
      this.fpsFrameCount++;
    });
    __publicField(this, "buttonDown", (controller, button) => {
      this.controllers[controller].buttonDown(button);
    });
    __publicField(this, "buttonUp", (controller, button) => {
      this.controllers[controller].buttonUp(button);
    });
    __publicField(this, "zapperMove", (x, y) => {
      if (!this.mmap) return;
      this.mmap.zapperX = x;
      this.mmap.zapperY = y;
    });
    __publicField(this, "zapperFireDown", () => {
      if (!this.mmap) return;
      this.mmap.zapperFired = true;
    });
    __publicField(this, "zapperFireUp", () => {
      if (!this.mmap) return;
      this.mmap.zapperFired = false;
    });
    this.opts = __spreadValues({
      onFrame: function() {
      },
      onAudioSample: null,
      onStatusUpdate: function() {
      },
      onBatteryRamWrite: function() {
      },
      emulateSound: true,
      sampleRate: 48e3
    }, opts);
    this.ui = {
      writeFrame: this.opts.onFrame,
      updateStatus: this.opts.onStatusUpdate
    };
    this.cpu = new cpu_default(this);
    this.ppu = new ppu_default(this);
    this.papu = new papu_default(this);
    this.cpu.ppu = this.ppu;
    this.cpu.papu = this.papu;
    this.gameGenie = new gamegenie_default();
    this.gameGenie.onChange = () => this.cpu._updateCartridgeLoader();
    this.mmap = null;
    this.controllers = {
      1: new controller_default(),
      2: new controller_default()
    };
    this.fpsFrameCount = 0;
    this.rom = null;
    this.romData = null;
    this.ui.updateStatus("Ready to load a ROM.");
  }
  // Power-cycles the console: switches it off and on again with the same
  // cartridge inserted. Every component (CPU, PPU, APU and the cartridge's
  // mapper) is rebuilt in its power-on state, and the ROM's PRG/CHR banks
  // are copied into the fresh memory, so this is equivalent to calling
  // loadROM() again with the same ROM data. It's also how to recover after
  // the emulator has crashed (see `crashed`).
  //
  // This is *not* the console's reset button, which only resets the CPU and
  // a few registers and leaves RAM, the PPU and the cartridge's state alone.
  // See https://www.nesdev.org/wiki/CPU_power_up_state
  //
  // Cartridge RAM at $6000-$7FFF (including battery-backed save RAM) is
  // cleared too, as it is by loadROM(). Hosts that persist save RAM do so
  // through the onBatteryRamWrite callback.
  reset() {
    this.cpu = new cpu_default(this);
    this.ppu = new ppu_default(this);
    this.papu = new papu_default(this);
    this.cpu.ppu = this.ppu;
    this.cpu.papu = this.papu;
    this.mmap = null;
    if (this.rom !== null) {
      this.mmap = this.rom.createMapper();
      this.mmap.loadROM();
      this.cpu._updateCartridgeLoader();
      this.ppu.setMirroring(this.rom.getMirroringType());
    }
    this.lastFpsTime = null;
    this.fpsFrameCount = 0;
    this.crashed = false;
  }
  getFPS() {
    const now = Date.now();
    let fps = null;
    if (this.lastFpsTime) {
      fps = this.fpsFrameCount / ((now - this.lastFpsTime) / 1e3);
    }
    this.fpsFrameCount = 0;
    this.lastFpsTime = now;
    return fps;
  }
  reloadROM() {
    if (this.romData !== null) {
      this.loadROM(this.romData);
    }
  }
  // Inserts a cartridge and powers the console on. The ROM file is parsed
  // and validated first, so an invalid file throws and leaves the current
  // cartridge (if any) in place.
  loadROM(data) {
    const rom = new rom_default(this);
    rom.load(data);
    this.rom = rom;
    this.romData = data;
    this.reset();
  }
  // Adjust audio sample timing for a non-standard host frame rate. At the
  // default 60fps each frame() produces ~800 samples at 48kHz. If the host
  // calls frame() less often (e.g. 30fps), the sample timer must fire more
  // frequently per CPU cycle so each frame still fills the audio buffer.
  setFramerate(rate) {
    this.papu.setFrameRate(rate);
  }
  toJSON() {
    return {
      // Bumped when the save state format changes incompatibly. Version 2
      // is the cycle-accurate CPU/PPU/APU.
      version: SAVE_STATE_VERSION,
      // romData: this.romData,
      cpu: this.cpu.toJSON(),
      mmap: this.mmap.toJSON(),
      ppu: this.ppu.toJSON(),
      papu: this.papu.toJSON(),
      controllers: {
        1: this.controllers[1].toJSON(),
        2: this.controllers[2].toJSON()
      }
    };
  }
  fromJSON(s) {
    if (s.version !== SAVE_STATE_VERSION) {
      throw new Error(
        "This save state was made with an incompatible version of JSNES."
      );
    }
    this.reset();
    this.cpu.fromJSON(s.cpu);
    this.mmap.fromJSON(s.mmap);
    this.cpu._updateCartridgeLoader();
    this.ppu.fromJSON(s.ppu);
    this.papu.fromJSON(s.papu);
    if (s.controllers) {
      if (s.controllers[1]) this.controllers[1].fromJSON(s.controllers[1]);
      if (s.controllers[2]) this.controllers[2].fromJSON(s.controllers[2]);
    }
  }
};
var nes_default = NES;

// ../../../tmp/cores/jsnes/src/browser/screen.js
var SCREEN_WIDTH = 256;
var SCREEN_HEIGHT = 240;
var Screen = class {
  constructor(container, options = {}) {
    __publicField(this, "setBuffer", (buffer) => {
      for (var y = 0; y < SCREEN_HEIGHT; ++y) {
        for (var x = 0; x < SCREEN_WIDTH; ++x) {
          var i = y * 256 + x;
          this.buf32[i] = 4278190080 | buffer[i];
        }
      }
    });
    __publicField(this, "writeBuffer", () => {
      this.imageData.data.set(this.buf8);
      this.context.putImageData(this.imageData, 0, 0);
    });
    __publicField(this, "fitInParent", () => {
      let parent = this.canvas.parentNode;
      let parentWidth = parent.clientWidth;
      let parentHeight = parent.clientHeight;
      let parentRatio = parentWidth / parentHeight;
      let desiredRatio = SCREEN_WIDTH / SCREEN_HEIGHT;
      if (desiredRatio < parentRatio) {
        this.canvas.style.width = `${Math.round(parentHeight * desiredRatio)}px`;
        this.canvas.style.height = `${parentHeight}px`;
      } else {
        this.canvas.style.width = `${parentWidth}px`;
        this.canvas.style.height = `${Math.round(parentWidth / desiredRatio)}px`;
      }
    });
    this.onMouseDown = options.onMouseDown;
    this.onMouseUp = options.onMouseUp;
    this.canvas = document.createElement("canvas");
    this.canvas.width = SCREEN_WIDTH;
    this.canvas.height = SCREEN_HEIGHT;
    this.canvas.style.imageRendering = "pixelated";
    this.canvas.style.imageRendering = "crisp-edges";
    container.appendChild(this.canvas);
    this._handleMouseDown = (e) => {
      if (!this.onMouseDown) return;
      let scale = SCREEN_WIDTH / parseFloat(this.canvas.style.width);
      let rect = this.canvas.getBoundingClientRect();
      let x = Math.round((e.clientX - rect.left) * scale);
      let y = Math.round((e.clientY - rect.top) * scale);
      this.onMouseDown(x, y);
    };
    this._handleMouseUp = () => {
      if (this.onMouseUp) this.onMouseUp();
    };
    this.canvas.addEventListener("mousedown", this._handleMouseDown);
    this.canvas.addEventListener("mouseup", this._handleMouseUp);
    this._initCanvas();
  }
  _initCanvas() {
    this.context = this.canvas.getContext("2d");
    this.imageData = this.context.getImageData(
      0,
      0,
      SCREEN_WIDTH,
      SCREEN_HEIGHT
    );
    this.context.fillStyle = "black";
    this.context.fillRect(0, 0, SCREEN_WIDTH, SCREEN_HEIGHT);
    this.buf = new ArrayBuffer(this.imageData.data.length);
    this.buf8 = new Uint8ClampedArray(this.buf);
    this.buf32 = new Uint32Array(this.buf);
    for (var i = 0; i < this.buf32.length; ++i) {
      this.buf32[i] = 4278190080;
    }
  }
  screenshot() {
    var img = new Image();
    img.src = this.canvas.toDataURL("image/png");
    return img;
  }
  destroy() {
    this.canvas.removeEventListener("mousedown", this._handleMouseDown);
    this.canvas.removeEventListener("mouseup", this._handleMouseUp);
    this.canvas.parentNode.removeChild(this.canvas);
  }
};

// ../../../tmp/cores/jsnes/src/browser/speakers.js
var workletCode = `
class NESAudioProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    // Circular buffer sized to hold ~170ms of audio at 48kHz (8192 samples).
    this.capacity = 8192;
    this.bufferL = new Float32Array(this.capacity);
    this.bufferR = new Float32Array(this.capacity);
    this.readPos = 0;
    this.writePos = 0;
    this.count = 0;

    this.port.onmessage = (e) => {
      if (e.data.type === "samples") {
        const left = e.data.left;
        const right = e.data.right;
        const len = left.length;

        // If adding these samples would overflow, drop oldest to make room
        if (this.count + len > this.capacity) {
          const drop = this.count + len - this.capacity;
          this.readPos = (this.readPos + drop) % this.capacity;
          this.count -= drop;
        }

        for (let i = 0; i < len; i++) {
          this.bufferL[this.writePos] = left[i];
          this.bufferR[this.writePos] = right[i];
          this.writePos = (this.writePos + 1) % this.capacity;
        }
        this.count += len;
      }
    };
  }

  process(inputs, outputs) {
    const output = outputs[0];
    if (!output || output.length < 2) return true;

    const outL = output[0];
    const outR = output[1];
    const size = outL.length;

    if (this.count < size) {
      for (let i = 0; i < this.count; i++) {
        outL[i] = this.bufferL[this.readPos];
        outR[i] = this.bufferR[this.readPos];
        this.readPos = (this.readPos + 1) % this.capacity;
      }
      for (let i = this.count; i < size; i++) {
        outL[i] = 0;
        outR[i] = 0;
      }
      this.count = 0;
      this.port.postMessage({ type: "underrun" });
    } else {
      for (let i = 0; i < size; i++) {
        outL[i] = this.bufferL[this.readPos];
        outR[i] = this.bufferR[this.readPos];
        this.readPos = (this.readPos + 1) % this.capacity;
      }
      this.count -= size;
    }

    return true;
  }
}

registerProcessor("nes-audio-processor", NESAudioProcessor);
`;
var BATCH_SIZE = 128;
var Speakers = class {
  constructor({ onBufferUnderrun }) {
    __publicField(this, "writeSample", (left, right) => {
      if (!this.node) return;
      this.batchL[this.batchPos] = left;
      this.batchR[this.batchPos] = right;
      this.batchPos++;
      if (this.batchPos >= BATCH_SIZE) {
        this.node.port.postMessage({
          type: "samples",
          left: this.batchL.slice(),
          right: this.batchR.slice()
        });
        this.batchPos = 0;
      }
    });
    this.onBufferUnderrun = onBufferUnderrun;
    this.audioCtx = null;
    this.node = null;
    this.batchL = new Float32Array(BATCH_SIZE);
    this.batchR = new Float32Array(BATCH_SIZE);
    this.batchPos = 0;
  }
  getSampleRate() {
    if (this.audioCtx) {
      return this.audioCtx.sampleRate;
    }
    return 44100;
  }
  // start() is async because audioWorklet.addModule() returns a promise.
  // Callers may fire-and-forget — the node will be null until the worklet
  // loads, and writeSample() silently drops samples during that brief window.
  async start() {
    if (!window.AudioContext) {
      return;
    }
    this.audioCtx = new window.AudioContext();
    const blob = new Blob([workletCode], { type: "application/javascript" });
    const workletUrl = URL.createObjectURL(blob);
    await this.audioCtx.audioWorklet.addModule(workletUrl);
    URL.revokeObjectURL(workletUrl);
    this.node = new AudioWorkletNode(this.audioCtx, "nes-audio-processor", {
      outputChannelCount: [2]
    });
    this.node.port.onmessage = (e) => {
      if (e.data.type === "underrun" && this.onBufferUnderrun) {
        this.onBufferUnderrun();
      }
    };
    this.node.connect(this.audioCtx.destination);
    if (this.audioCtx.state === "suspended") {
      this._resumeOnInteraction = () => {
        if (this.audioCtx) {
          this.audioCtx.resume();
        }
        this._removeResumeListeners();
      };
      document.addEventListener("keydown", this._resumeOnInteraction);
      document.addEventListener("mousedown", this._resumeOnInteraction);
      document.addEventListener("touchstart", this._resumeOnInteraction);
    }
  }
  _removeResumeListeners() {
    if (this._resumeOnInteraction) {
      document.removeEventListener("keydown", this._resumeOnInteraction);
      document.removeEventListener("mousedown", this._resumeOnInteraction);
      document.removeEventListener("touchstart", this._resumeOnInteraction);
      this._resumeOnInteraction = null;
    }
  }
  stop() {
    this._removeResumeListeners();
    if (this.node) {
      this.node.disconnect(this.audioCtx.destination);
      this.node = null;
    }
    if (this.audioCtx) {
      this.audioCtx.close().catch((e) => console.error(e));
      this.audioCtx = null;
    }
    this.batchPos = 0;
  }
  // Flush any remaining batched samples to the worklet. Called after each
  // frame to ensure partial batches are sent promptly.
  flush() {
    if (this.batchPos > 0 && this.node) {
      this.node.port.postMessage({
        type: "samples",
        left: this.batchL.slice(0, this.batchPos),
        right: this.batchR.slice(0, this.batchPos)
      });
      this.batchPos = 0;
    }
  }
};

// ../../../tmp/cores/jsnes/src/browser/frame-timer.js
var debugEnabled = false;
try {
  debugEnabled = !!localStorage.getItem("jsnes_debug");
} catch (e) {
}
var FPS = 60.098;
var FrameTimer = class {
  constructor(props) {
    __publicField(this, "onAnimationFrame", (time) => {
      this.requestAnimationFrame();
      let excess = time % this.interval;
      let newFrameTime = time - excess;
      if (!this.lastFrameTime) {
        this.lastFrameTime = newFrameTime;
        return;
      }
      let numFrames = Math.round(
        (newFrameTime - this.lastFrameTime) / this.interval
      );
      if (numFrames <= 0) {
        return;
      }
      this.generateFrame();
      this.onWriteFrame();
      let timeToNextFrame = this.interval - excess;
      for (let i = 1; i < numFrames; i++) {
        setTimeout(
          () => {
            this.generateFrame();
          },
          i * timeToNextFrame / numFrames
        );
      }
      if (numFrames > 1 && debugEnabled) {
        console.log("SKIP", numFrames - 1, this.lastFrameTime);
      }
    });
    this.onGenerateFrame = props.onGenerateFrame;
    this.onWriteFrame = props.onWriteFrame;
    this.onAnimationFrame = this.onAnimationFrame.bind(this);
    this.running = true;
    this.interval = 1e3 / FPS;
    this.lastFrameTime = false;
  }
  start() {
    this.running = true;
    this.requestAnimationFrame();
  }
  stop() {
    this.running = false;
    if (this._requestID) window.cancelAnimationFrame(this._requestID);
    this.lastFrameTime = false;
  }
  requestAnimationFrame() {
    this._requestID = window.requestAnimationFrame(this.onAnimationFrame);
  }
  generateFrame() {
    this.onGenerateFrame();
    this.lastFrameTime += this.interval;
  }
};

// ../../../tmp/cores/jsnes/src/browser/keyboard.js
var KEYS = {
  88: [1, controller_default.BUTTON_A, "X"],
  // X
  89: [1, controller_default.BUTTON_B, "Y"],
  // Y (Central European keyboard)
  90: [1, controller_default.BUTTON_B, "Z"],
  // Z
  17: [1, controller_default.BUTTON_SELECT, "Right Ctrl"],
  // Right Ctrl
  13: [1, controller_default.BUTTON_START, "Enter"],
  // Enter
  38: [1, controller_default.BUTTON_UP, "Up"],
  // Up
  40: [1, controller_default.BUTTON_DOWN, "Down"],
  // Down
  37: [1, controller_default.BUTTON_LEFT, "Left"],
  // Left
  39: [1, controller_default.BUTTON_RIGHT, "Right"],
  // Right
  83: [1, controller_default.BUTTON_TURBO_A, "S"],
  // S
  65: [1, controller_default.BUTTON_TURBO_B, "A"],
  // A
  103: [2, controller_default.BUTTON_A, "Num-7"],
  // Num-7
  105: [2, controller_default.BUTTON_B, "Num-9"],
  // Num-9
  99: [2, controller_default.BUTTON_SELECT, "Num-3"],
  // Num-3
  97: [2, controller_default.BUTTON_START, "Num-1"],
  // Num-1
  104: [2, controller_default.BUTTON_UP, "Num-8"],
  // Num-8
  98: [2, controller_default.BUTTON_DOWN, "Num-2"],
  // Num-2
  100: [2, controller_default.BUTTON_LEFT, "Num-4"],
  // Num-4
  102: [2, controller_default.BUTTON_RIGHT, "Num-6"]
  // Num-6
};
var KeyboardController = class {
  constructor(options) {
    __publicField(this, "loadKeys", () => {
      var keys;
      try {
        keys = localStorage.getItem("keys");
        if (keys) {
          keys = JSON.parse(keys);
        }
      } catch (e) {
        console.warn("Failed to get keys from localStorage.", e);
      }
      this.keys = keys || KEYS;
    });
    __publicField(this, "setKeys", (newKeys) => {
      try {
        localStorage.setItem("keys", JSON.stringify(newKeys));
        this.keys = newKeys;
      } catch (e) {
        console.warn("Failed to set keys in localStorage.", e);
      }
    });
    __publicField(this, "handleKeyDown", (e) => {
      var key = this.keys[e.keyCode];
      if (key) {
        this.onButtonDown(key[0], key[1]);
        e.preventDefault();
      }
    });
    __publicField(this, "handleKeyUp", (e) => {
      var key = this.keys[e.keyCode];
      if (key) {
        this.onButtonUp(key[0], key[1]);
        e.preventDefault();
      }
    });
    __publicField(this, "handleKeyPress", (e) => {
      if (this.keys[e.keyCode]) {
        e.preventDefault();
      }
    });
    this.onButtonDown = options.onButtonDown;
    this.onButtonUp = options.onButtonUp;
  }
};

// ../../../tmp/cores/jsnes/src/browser/gamepad.js
var GamepadController = class {
  constructor(options) {
    __publicField(this, "disableIfGamepadEnabled", (callback) => {
      var self = this;
      return (playerId, buttonId) => {
        if (!self.gamepadConfig) {
          return callback(playerId, buttonId);
        }
        var playerGamepadId = self.gamepadConfig.playerGamepadId;
        if (!playerGamepadId || !playerGamepadId[playerId - 1]) {
          return callback(playerId, buttonId);
        }
      };
    });
    __publicField(this, "_getPlayerNumberFromGamepad", (gamepad) => {
      if (this.gamepadConfig.playerGamepadId[0] === gamepad.id) {
        return 1;
      }
      if (this.gamepadConfig.playerGamepadId[1] === gamepad.id) {
        return 2;
      }
      return 1;
    });
    __publicField(this, "poll", () => {
      const gamepads = navigator.getGamepads ? navigator.getGamepads() : navigator.webkitGetGamepads();
      const usedPlayers = [];
      for (let gamepadIndex = 0; gamepadIndex < gamepads.length; gamepadIndex++) {
        const gamepad = gamepads[gamepadIndex];
        const previousGamepad = this.gamepadState[gamepadIndex];
        if (!gamepad) {
          continue;
        }
        if (!previousGamepad) {
          this.gamepadState[gamepadIndex] = gamepad;
          continue;
        }
        const buttons = gamepad.buttons;
        const previousButtons = previousGamepad.buttons;
        if (this.buttonCallback) {
          for (let code = 0; code < gamepad.axes.length; code++) {
            const axis = gamepad.axes[code];
            const previousAxis = previousGamepad.axes[code];
            if (axis === -1 && previousAxis !== -1) {
              this.buttonCallback({
                gamepadId: gamepad.id,
                type: "axis",
                code,
                value: axis
              });
            }
            if (axis === 1 && previousAxis !== 1) {
              this.buttonCallback({
                gamepadId: gamepad.id,
                type: "axis",
                code,
                value: axis
              });
            }
          }
          for (let code = 0; code < buttons.length; code++) {
            const button = buttons[code];
            const previousButton = previousButtons[code];
            if (button.pressed && !previousButton.pressed) {
              this.buttonCallback({
                gamepadId: gamepad.id,
                type: "button",
                code
              });
            }
          }
        } else if (this.gamepadConfig) {
          let playerNumber = this._getPlayerNumberFromGamepad(gamepad);
          if (usedPlayers.length < 2) {
            if (usedPlayers.indexOf(playerNumber) !== -1) {
              playerNumber++;
              if (playerNumber > 2) playerNumber = 1;
            }
            usedPlayers.push(playerNumber);
            if (this.gamepadConfig.configs[gamepad.id]) {
              const configButtons = this.gamepadConfig.configs[gamepad.id].buttons;
              for (let i = 0; i < configButtons.length; i++) {
                const configButton = configButtons[i];
                if (configButton.type === "button") {
                  const code = configButton.code;
                  const button = buttons[code];
                  const previousButton = previousButtons[code];
                  if (button.pressed && !previousButton.pressed) {
                    this.onButtonDown(playerNumber, configButton.buttonId);
                  } else if (!button.pressed && previousButton.pressed) {
                    this.onButtonUp(playerNumber, configButton.buttonId);
                  }
                } else if (configButton.type === "axis") {
                  const code = configButton.code;
                  const axis = gamepad.axes[code];
                  const previousAxis = previousGamepad.axes[code];
                  if (axis === configButton.value && previousAxis !== configButton.value) {
                    this.onButtonDown(playerNumber, configButton.buttonId);
                  }
                  if (axis !== configButton.value && previousAxis === configButton.value) {
                    this.onButtonUp(playerNumber, configButton.buttonId);
                  }
                }
              }
            }
          }
        }
        this.gamepadState[gamepadIndex] = {
          buttons: buttons.map((b) => {
            return { pressed: b.pressed };
          }),
          axes: gamepad.axes.slice(0)
        };
      }
    });
    __publicField(this, "promptButton", (f) => {
      if (!f) {
        this.buttonCallback = f;
      } else {
        this.buttonCallback = (buttonInfo) => {
          this.buttonCallback = null;
          f(buttonInfo);
        };
      }
    });
    __publicField(this, "loadGamepadConfig", () => {
      var gamepadConfig;
      try {
        gamepadConfig = localStorage.getItem("gamepadConfig");
        if (gamepadConfig) {
          gamepadConfig = JSON.parse(gamepadConfig);
        }
      } catch (e) {
        console.warn("Failed to get gamepadConfig from localStorage.", e);
      }
      this.gamepadConfig = gamepadConfig;
    });
    __publicField(this, "setGamepadConfig", (gamepadConfig) => {
      try {
        localStorage.setItem("gamepadConfig", JSON.stringify(gamepadConfig));
        this.gamepadConfig = gamepadConfig;
      } catch (e) {
        console.warn("Failed to set gamepadConfig in localStorage.", e);
      }
    });
    __publicField(this, "startPolling", () => {
      if (!(navigator.getGamepads || navigator.webkitGetGamepads)) {
        return { stop: () => {
        } };
      }
      let stopped = false;
      const loop = () => {
        if (stopped) return;
        this.poll();
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
      return {
        stop: () => {
          stopped = true;
        }
      };
    });
    this.onButtonDown = options.onButtonDown;
    this.onButtonUp = options.onButtonUp;
    this.gamepadState = [];
    this.buttonCallback = null;
  }
};

// ../../../tmp/cores/jsnes/src/browser/index.js
var debugEnabled2 = false;
try {
  debugEnabled2 = !!localStorage.getItem("jsnes_debug");
} catch (e) {
}
function debug(...args) {
  if (debugEnabled2) console.log(...args);
}
var Browser = class {
  constructor(options = {}) {
    this._options = options;
    this._screen = new Screen(options.container, {
      onMouseDown: (x, y) => {
        this.nes.zapperMove(x, y);
        this.nes.zapperFireDown();
      },
      onMouseUp: () => {
        this.nes.zapperFireUp();
      }
    });
    this._screen.fitInParent();
    this._speakers = new Speakers({
      onBufferUnderrun: () => {
        debug("Buffer underrun, running extra frames to catch up");
        this._frameTimer.generateFrame();
        this._frameTimer.generateFrame();
      }
    });
    this.nes = new nes_default({
      onFrame: this._screen.setBuffer,
      onStatusUpdate: debug,
      onAudioSample: this._speakers.writeSample,
      onBatteryRamWrite: options.onBatteryRamWrite || (() => {
      }),
      sampleRate: this._speakers.getSampleRate()
    });
    this._frameTimer = new FrameTimer({
      onGenerateFrame: () => {
        try {
          this.nes.frame();
          this._speakers.flush();
        } catch (e) {
          this.stop();
          if (this._options.onError) {
            this._options.onError(e);
          }
        }
      },
      onWriteFrame: this._screen.writeBuffer
    });
    this.gamepad = new GamepadController({
      onButtonDown: this.nes.buttonDown,
      onButtonUp: this.nes.buttonUp
    });
    this.gamepad.loadGamepadConfig();
    this._gamepadPolling = this.gamepad.startPolling();
    this.keyboard = new KeyboardController({
      onButtonDown: this.gamepad.disableIfGamepadEnabled(this.nes.buttonDown),
      onButtonUp: this.gamepad.disableIfGamepadEnabled(this.nes.buttonUp)
    });
    this.keyboard.loadKeys();
    document.addEventListener("keydown", this.keyboard.handleKeyDown);
    document.addEventListener("keyup", this.keyboard.handleKeyUp);
    document.addEventListener("keypress", this.keyboard.handleKeyPress);
    if (options.romData) {
      this.nes.loadROM(options.romData);
      this.start();
    }
  }
  start() {
    this._frameTimer.start();
    this._speakers.start();
    this._fpsInterval = setInterval(() => {
      debug(`FPS: ${this.nes.getFPS()}`);
    }, 1e3);
  }
  stop() {
    this._frameTimer.stop();
    this._speakers.stop();
    clearInterval(this._fpsInterval);
  }
  loadROM(data) {
    this.stop();
    this.nes.loadROM(data);
    this.start();
  }
  /**
   * Fill parent element with screen. Call if parent element changes size.
   */
  fitInParent() {
    this._screen.fitInParent();
  }
  screenshot() {
    return this._screen.screenshot();
  }
  /**
   * Clean up all resources: stop emulation, remove event listeners, remove canvas.
   */
  destroy() {
    this.stop();
    document.removeEventListener("keydown", this.keyboard.handleKeyDown);
    document.removeEventListener("keyup", this.keyboard.handleKeyUp);
    document.removeEventListener("keypress", this.keyboard.handleKeyPress);
    this._gamepadPolling.stop();
    this._screen.destroy();
  }
  /**
   * Load ROM data from a URL via XHR.
   */
  static loadROMFromURL(url, callback) {
    var req = new XMLHttpRequest();
    req.open("GET", url);
    req.overrideMimeType("text/plain; charset=x-user-defined");
    req.onerror = () => callback(new Error(`Error loading ${url}: ${req.statusText}`));
    req.onload = function() {
      if (this.status === 200) {
        callback(null, this.responseText);
      } else if (this.status === 0) {
      } else {
        req.onerror();
      }
    };
    req.send();
    return req;
  }
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  Browser,
  Controller,
  GameGenie,
  NES
});
