// Blockly block definitions + a hand-written async generator.
// Every statement compiles to an awaited API call, so the physics keeps running.

const B = window.Blockly;

const COLOUR_MOTION = 210;
const COLOUR_SENSOR = 160;
const COLOUR_MISSION = 285;

const num = (name, label, def, min) => ({
  type: 'input_value', name, check: 'Number',
  ...(def !== undefined ? { shadow: { type: 'math_number', fields: { NUM: def } } } : {}),
});

const DEFS = [
  // ---------------- motion ----------------
  { type: 'rov_dive', message0: '下潛至 %1 m', args0: [num('D', 'm', 5)], previousStatement: null, nextStatement: null, colour: COLOUR_MOTION, tooltip: '閉環下潛到指定深度並穩定' },
  { type: 'rov_hold_depth', message0: '保持深度 %1 m', args0: [num('D', 'm', 5)], previousStatement: null, nextStatement: null, colour: COLOUR_MOTION },
  { type: 'rov_alt', message0: '升至離底 %1 m', args0: [num('A', 'm', 1.5)], previousStatement: null, nextStatement: null, colour: COLOUR_MOTION },
  { type: 'rov_hold_alt', message0: '保持離底高度 %1 m', args0: [num('A', 'm', 1.5)], previousStatement: null, nextStatement: null, colour: COLOUR_MOTION },
  { type: 'rov_turn_to', message0: '轉至航向 %1 °', args0: [num('H', 'deg', 0)], previousStatement: null, nextStatement: null, colour: COLOUR_MOTION },
  { type: 'rov_turn_by', message0: '轉向 %1 ° (負數=左轉)', args0: [num('H', 'deg', 90)], previousStatement: null, nextStatement: null, colour: COLOUR_MOTION },
  { type: 'rov_fwd', message0: '前進 %1 秒，動力 %2', args0: [num('T', 's', 2), num('P', '0-1', 0.7)], previousStatement: null, nextStatement: null, colour: COLOUR_MOTION },
  { type: 'rov_back', message0: '後退 %1 秒，動力 %2', args0: [num('T', 's', 2), num('P', '0-1', 0.6)], previousStatement: null, nextStatement: null, colour: COLOUR_MOTION },
  { type: 'rov_strafe', message0: '側移 %1 秒，動力 %2 (正=右)', args0: [num('T', 's', 2), num('P', '0-1', 0.6)], previousStatement: null, nextStatement: null, colour: COLOUR_MOTION },
  { type: 'rov_up', message0: '上浮 %1 秒，動力 %2', args0: [num('T', 's', 1.5), num('P', '0-1', 0.6)], previousStatement: null, nextStatement: null, colour: COLOUR_MOTION },
  { type: 'rov_down', message0: '下沉 %1 秒，動力 %2', args0: [num('T', 's', 1.5), num('P', '0-1', 0.6)], previousStatement: null, nextStatement: null, colour: COLOUR_MOTION },
  { type: 'rov_reach', message0: '駛往座標 x %1 z %2 (容差 %3 m)', args0: [num('X', 'x', 0), num('Z', 'z', 20), num('R', 'm', 1.5)], previousStatement: null, nextStatement: null, colour: COLOUR_MOTION, tooltip: '自己轉向、頂流、到點自動停' },
  { type: 'rov_station', message0: '保持定點 x %1 z %2', args0: [num('X', 'x', 0), num('Z', 'z', 25)], previousStatement: null, nextStatement: null, colour: COLOUR_MOTION },
  { type: 'rov_stop', message0: '停止推進器', previousStatement: null, nextStatement: null, colour: COLOUR_MOTION },
  { type: 'rov_wait', message0: '等待 %1 秒', args0: [num('T', 's', 3)], previousStatement: null, nextStatement: null, colour: COLOUR_MOTION },

  // ---------------- sensors ----------------
  { type: 'sen_depth', message0: '深度 (m)', output: 'Number', colour: COLOUR_SENSOR },
  { type: 'sen_alt', message0: '離底高度 (m)', output: 'Number', colour: COLOUR_SENSOR },
  { type: 'sen_heading', message0: '航向 (°)', output: 'Number', colour: COLOUR_SENSOR },
  { type: 'sen_sonar', message0: '前方聲納距離 (m)', output: 'Number', colour: COLOUR_SENSOR },
  { type: 'sen_pitch', message0: '俯仰角 (°)', output: 'Number', colour: COLOUR_SENSOR },
  { type: 'sen_speed', message0: '水平速度 (m/s)', output: 'Number', colour: COLOUR_SENSOR },
  { type: 'sen_x', message0: '位置 x (m)', output: 'Number', colour: COLOUR_SENSOR },
  { type: 'sen_z', message0: '位置 z (m)', output: 'Number', colour: COLOUR_SENSOR },
  { type: 'sen_time', message0: '任務時間 (s)', output: 'Number', colour: COLOUR_SENSOR },
  { type: 'sen_current', message0: '水流速度 (m/s)', output: 'Number', colour: COLOUR_SENSOR, tooltip: 'ROV 位置嘅即時流速（含隨機湍流）' },
  { type: 'sen_current_dir', message0: '水流方向 (°)', output: 'Number', colour: COLOUR_SENSOR, tooltip: '水流去向，0° = 向北，90° = 向東' },

  // ---------------- mission ----------------
  { type: 'rov_until', message0: '一直等到 %1', args0: [{ type: 'input_value', name: 'COND', check: 'Boolean' }], previousStatement: null, nextStatement: null, colour: COLOUR_MISSION, tooltip: '每幀檢查，條件成立才繼續（最多 120 秒）' },
  { type: 'rov_log', message0: '記錄 %1', args0: [{ type: 'input_value', name: 'TXT', check: null, shadow: { type: 'text', fields: { TEXT: '到達檢查點' } } }], previousStatement: null, nextStatement: null, colour: COLOUR_MISSION },
];

export function defineBlocks() {
  const api = B.common || B;
  api.defineBlocksWithJsonArray(DEFS);

  // toolbox: sensors + logic + math live in the built-in categories
}

export const TOOLBOX = {
  kind: 'categoryToolbox',
  contents: [
    {
      kind: 'category', name: '動作', colour: '210',
      contents: [
        { kind: 'block', type: 'rov_dive' },
        { kind: 'block', type: 'rov_alt' },
        { kind: 'block', type: 'rov_hold_depth' },
        { kind: 'block', type: 'rov_hold_alt' },
        { kind: 'block', type: 'rov_turn_to' },
        { kind: 'block', type: 'rov_reach' },
        { kind: 'block', type: 'rov_station' },
        { kind: 'block', type: 'rov_fwd' },
        { kind: 'block', type: 'rov_back' },
        { kind: 'block', type: 'rov_strafe' },
        { kind: 'block', type: 'rov_up' },
        { kind: 'block', type: 'rov_down' },
        { kind: 'block', type: 'rov_wait' },
        { kind: 'block', type: 'rov_stop' },
      ],
    },
    {
      kind: 'category', name: '傳感器', colour: '160',
      contents: [
        { kind: 'block', type: 'sen_depth' },
        { kind: 'block', type: 'sen_alt' },
        { kind: 'block', type: 'sen_heading' },
        { kind: 'block', type: 'sen_sonar' },
        { kind: 'block', type: 'sen_pitch' },
        { kind: 'block', type: 'sen_speed' },
        { kind: 'block', type: 'sen_x' },
        { kind: 'block', type: 'sen_z' },
        { kind: 'block', type: 'sen_time' },
        { kind: 'block', type: 'sen_current' },
        { kind: 'block', type: 'sen_current_dir' },
      ],
    },
    {
      kind: 'category', name: '控制', colour: '120',
      contents: [
        { kind: 'block', type: 'controls_if' },
        { kind: 'block', type: 'controls_if', extraState: { hasElse: true } },
        { kind: 'block', type: 'controls_repeat_ext', inputs: { TIMES: { shadow: { type: 'math_number', fields: { NUM: 3 } } } } },
        { kind: 'block', type: 'controls_whileUntil' },
        { kind: 'block', type: 'rov_until' },
        { kind: 'block', type: 'rov_log' },
      ],
    },
    {
      kind: 'category', name: '邏輯', colour: '210',
      contents: [
        { kind: 'block', type: 'logic_compare' },
        { kind: 'block', type: 'logic_operation' },
        { kind: 'block', type: 'logic_negate' },
        { kind: 'block', type: 'logic_boolean' },
      ],
    },
    {
      kind: 'category', name: '數學', colour: '230',
      contents: [
        { kind: 'block', type: 'math_number' },
        { kind: 'block', type: 'math_arithmetic' },
        { kind: 'block', type: 'math_single' },
        { kind: 'block', type: 'math_round' },
      ],
    },
    { kind: 'category', name: '變數', colour: '330', custom: 'VARIABLE' },
  ],
};

// ---------------------------------------------------------------------
// Generator: walk the tree, emit async JS.

const q = (s) => JSON.stringify(String(s));

export function generate(workspace) {
  const lines = [];
  const indent = (n) => '  '.repeat(n);

  function expr(block) {
    if (!block) return '0';
    switch (block.type) {
      case 'math_number': return String(Number(block.getFieldValue('NUM') || 0));
      case 'math_arithmetic': {
        const op = { ADD: '+', MINUS: '-', MULTIPLY: '*', DIVIDE: '/', POWER: '**' }[block.getFieldValue('OP')];
        return `(${expr(block.getInputTargetBlock('A'))} ${op} ${expr(block.getInputTargetBlock('B'))})`;
      }
      case 'math_single': {
        const op = block.getFieldValue('OP');
        const v = expr(block.getInputTargetBlock('NUM'));
        const fn = { ROOT: 'Math.sqrt', ABS: 'Math.abs', NEG: '-', LN: 'Math.log', LOG10: 'Math.log10', EXP: 'Math.exp' }[op];
        return `(${fn}(${v}))`;
      }
      case 'math_round': {
        const v = expr(block.getInputTargetBlock('NUM'));
        const f = { ROUND: 'Math.round', ROUNDUP: 'Math.ceil', ROUNDDOWN: 'Math.floor' }[block.getFieldValue('OP')];
        return `${f}(${v})`;
      }
      case 'text': return q(block.getFieldValue('TEXT') || '');
      case 'logic_compare': {
        const op = { EQ: '==', NEQ: '!=', LT: '<', LTE: '<=', GT: '>', GTE: '>=' }[block.getFieldValue('OP')];
        return `(${expr(block.getInputTargetBlock('A'))} ${op} ${expr(block.getInputTargetBlock('B'))})`;
      }
      case 'logic_operation': {
        const op = block.getFieldValue('OP') === 'AND' ? '&&' : '||';
        return `(${expr(block.getInputTargetBlock('A'))} ${op} ${expr(block.getInputTargetBlock('B'))})`;
      }
      case 'logic_negate': return `(!${expr(block.getInputTargetBlock('BOOL'))})`;
      case 'logic_boolean': return block.getFieldValue('BOOL') === 'TRUE' ? 'true' : 'false';
      case 'variables_get': return `v_${sanitize(varName(block))}`;
      case 'sen_depth': return 'rov.depth()';
      case 'sen_alt': return 'rov.altitude()';
      case 'sen_heading': return 'rov.heading()';
      case 'sen_sonar': return 'rov.sonar()';
      case 'sen_pitch': return 'rov.pitch()';
      case 'sen_speed': return 'rov.speed()';
      case 'sen_x': return 'rov.x()';
      case 'sen_z': return 'rov.z()';
      case 'sen_time': return 'rov.time()';
      case 'sen_current': return 'rov.currentSpeed()';
      case 'sen_current_dir': return 'rov.currentDir()';
      default: return '0';
    }
  }

  function stmt(block, depth) {
    while (block) {
      const pad = indent(depth);
      switch (block.type) {
        case 'rov_dive': lines.push(`${pad}await rov.diveTo(${expr(block.getInputTargetBlock('D'))});`); break;
        case 'rov_alt': lines.push(`${pad}await rov.ascendToAlt(${expr(block.getInputTargetBlock('A'))});`); break;
        case 'rov_hold_depth': lines.push(`${pad}rov.holdDepth(${expr(block.getInputTargetBlock('D'))});`); break;
        case 'rov_hold_alt': lines.push(`${pad}rov.holdAltitude(${expr(block.getInputTargetBlock('A'))});`); break;
        case 'rov_turn_to': lines.push(`${pad}await rov.turnTo(${expr(block.getInputTargetBlock('H'))});`); break;
        case 'rov_turn_by': lines.push(`${pad}await rov.turnTo(rov.heading() + ${expr(block.getInputTargetBlock('H'))});`); break;
        case 'rov_fwd': lines.push(`${pad}await rov.forward(${expr(block.getInputTargetBlock('T'))}, ${expr(block.getInputTargetBlock('P'))});`); break;
        case 'rov_back': lines.push(`${pad}await rov.backward(${expr(block.getInputTargetBlock('T'))}, ${expr(block.getInputTargetBlock('P'))});`); break;
        case 'rov_strafe': lines.push(`${pad}await rov.strafe(${expr(block.getInputTargetBlock('T'))}, ${expr(block.getInputTargetBlock('P'))});`); break;
        case 'rov_up': lines.push(`${pad}await rov.ascend(${expr(block.getInputTargetBlock('T'))}, ${expr(block.getInputTargetBlock('P'))});`); break;
        case 'rov_down': lines.push(`${pad}await rov.descend(${expr(block.getInputTargetBlock('T'))}, ${expr(block.getInputTargetBlock('P'))});`); break;
        case 'rov_reach': lines.push(`${pad}await rov.reach(${expr(block.getInputTargetBlock('X'))}, ${expr(block.getInputTargetBlock('Z'))}, ${expr(block.getInputTargetBlock('R'))});`); break;
        case 'rov_station': lines.push(`${pad}rov.station(${expr(block.getInputTargetBlock('X'))}, ${expr(block.getInputTargetBlock('Z'))});`); break;
        case 'rov_stop': lines.push(`${pad}await rov.stop();`); break;
        case 'rov_wait': lines.push(`${pad}await rov.wait(${expr(block.getInputTargetBlock('T'))});`); break;
        case 'rov_log': lines.push(`${pad}rov.log(${expr(block.getInputTargetBlock('TXT'))});`); break;
        case 'rov_until':
          lines.push(`${pad}await rov.waitUntil(() => ${expr(block.getInputTargetBlock('COND'))}, 120);`);
          break;
        case 'controls_if': {
          const n = block.elseifCount_ || 0;
          lines.push(`${pad}if ${expr(block.getInputTargetBlock('IF0'))} {`);
          stmt(block.getInputTargetBlock('DO0'), depth + 1);
          for (let i = 1; i <= n; i++) {
            lines.push(`${pad}} else if (${expr(block.getInputTargetBlock('IF' + i))}) {`);
            stmt(block.getInputTargetBlock('DO' + i), depth + 1);
          }
          if (block.elseCount_) {
            lines.push(`${pad}} else {`);
            stmt(block.getInputTargetBlock('ELSE'), depth + 1);
          }
          lines.push(`${pad}}`);
          break;
        }
        case 'controls_repeat_ext': {
          const v = `i_${Math.random().toString(36).slice(2, 6)}`;
          lines.push(`${pad}for (let ${v} = 0; ${v} < ${expr(block.getInputTargetBlock('TIMES'))}; ${v}++) {`);
          stmt(block.getInputTargetBlock('DO'), depth + 1);
          lines.push(`${pad}  await rov.tick();`);
          lines.push(`${pad}}`);
          break;
        }
        case 'controls_whileUntil': {
          const until = block.getFieldValue('MODE') === 'UNTIL';
          lines.push(`${pad}while (${until ? '!' : ''}(${expr(block.getInputTargetBlock('BOOL'))})) {`);
          stmt(block.getInputTargetBlock('DO'), depth + 1);
          lines.push(`${pad}  await rov.tick();`);
          lines.push(`${pad}  rov.guard();`);
          lines.push(`${pad}}`);
          break;
        }
        case 'variables_set': {
          lines.push(`${pad}v_${sanitize(varName(block))} = ${expr(block.getInputTargetBlock('VALUE'))};`);
          break;
        }
        default:
          lines.push(`${pad}// (unsupported block: ${block.type})`);
      }
      block = block.getNextBlock();
    }
  }

  const tops = workspace.getTopBlocks(true);
  for (const t of tops) stmt(t, 0);
  return lines.join('\n');
}

function varName(block) {
  const f = block.getField('VAR');
  if (f && typeof f.getText === 'function') return f.getText();
  const id = block.getFieldValue('VAR');
  const v = block.workspace?.getVariableById?.(id);
  return v ? v.name : String(id);
}

function sanitize(name) {
  return String(name).replace(/[^A-Za-z0-9_]/g, '_') || 'x';
}

export function variableDecls(workspace) {
  const vars = (workspace.getVariableMap?.().getAllVariables?.() || []);
  return vars.map((v) => `let v_${sanitize(v.name)} = 0;`).join('\n');
}