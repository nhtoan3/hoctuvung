import { pinyin } from 'pinyin-pro';

/**
 * Generates toned Pinyin for a Chinese word/phrase.
 */
export function generatePinyin(hanzi: string): string {
  const cleaned = hanzi.trim();
  if (!cleaned) return '';
  try {
    return pinyin(cleaned, { toneType: 'symbol' }).trim();
  } catch {
    return '';
  }
}

/**
 * Common Chinese character -> radical label map (50+ common radicals & HSK basics).
 */
const CHAR_RADICAL_MAP: Record<string, string[]> = {
  '有': ['nguyệt (月)'],
  '多': ['tịch (夕)'],
  '少': ['tiểu (小)'],
  '个': ['nhân (人)'],
  '哥': ['nhất (一)', 'khẩu (口)'],
  '呢': ['khẩu (口)', 'thi (尸)'],
  '没': ['chấm thủy (氵)', 'hựu (又)'],
  '家': ['miên (宀)'],
  '几': ['kỷ (几)'],
  '口': ['khẩu (口)'],
  '爸': ['phụ (父)'],
  '妈': ['nữ (女)', 'mã (马)'],
  '妹': ['nữ (女)', 'mộc (木)'],
  '和': ['hòa (禾)', 'khẩu (口)'],
  '儿': ['nhi (儿)'],
  '子': ['tử (子)'],
  '孩': ['tử (子)', 'đầu (亠)', 'nhân (人)'],
  '女': ['nữ (女)'],
  '岁': ['sơn (山)', 'tịch (夕)'],
  '他': ['nhân đứng (亻)'],
  '她': ['nữ (女)'],
  '它': ['miên (宀)'],
  '今': ['nhân (人)'],
  '年': ['thập (十)'],
  '大': ['đại (大)'],
  '小': ['tiểu (小)'],
  '人': ['nhân (人)'],
  '我': ['qua (戈)'],
  '你': ['nhân đứng (亻)', 'tiểu (小)'],
  '好': ['nữ (女)', 'tử (子)'],
  '是': ['nhật (日)'],
  '不': ['nhất (一)'],
  '了': ['ất (乙)'],
  '在': ['thổ (土)'],
  '去': ['thổ (土)', 'khư (厶)'],
  '来': ['mộc (木)'],
  '吃': ['khẩu (口)'],
  '喝': ['khẩu (口)', 'nhật (日)'],
  '看': ['mục (目)', 'thủ (手)'],
  '听': ['khẩu (口)', 'cân (斤)'],
  '说': ['ngôn (讠)', 'nhi (儿)'],
  '读': ['ngôn (讠)'],
  '写': ['mịch (冖)'],
  '学': ['tử (子)'],
  '生': ['sinh (生)'],
  '师': ['cân (巾)'],
  '老': ['lão (老)'],
  '友': ['hựu (又)'],
  '朋': ['nguyệt (月)'],
  '书': ['ất (乙)'],
  '水': ['thủy (水)'],
  '火': ['hỏa (火)'],
  '山': ['sơn (山)'],
  '木': ['mộc (木)'],
  '日': ['nhật (日)'],
  '月': ['nguyệt (月)'],
  '天': ['đại (大)'],
  '地': ['thổ (土)'],
  '风': ['phong (风)'],
  '雨': ['vũ (雨)'],
  '花': ['thảo (艹)', 'nhân đứng (亻)'],
  '茶': ['thảo (艹)', 'nhân (人)', 'mộc (木)'],
  '饭': ['thực (饣)'],
  '钱': ['kim (钅)'],
  '买': ['ất (乙)'],
  '卖': ['thập (十)'],
  '爱': ['trảo (爫)', 'hựu (又)'],
  '想': ['mộc (木)', 'mục (目)', 'tâm (心)'],
  '做': ['nhân đứng (亻)'],
  '工作': ['công (工)', 'nhân đứng (亻)'],
  '工': ['công (工)'],
  '作': ['nhân đứng (亻)'],
  '时': ['nhật (日)', 'thốn (寸)'],
  '间': ['môn (门)', 'nhật (日)'],
  '点': ['hỏa (灬)', 'chiếm (占)'],
  '分': ['bát (八)', 'đao (刀)'],
  '名': ['tịch (夕)', 'khẩu (口)'],
  '字': ['miên (宀)', 'tử (子)'],
  '国': ['vi (囗)', 'ngọc (玉)'],
  '中': ['cổn (丨)', 'khẩu (口)'],
  '文': ['văn (文)'],
  '语': ['ngôn (讠)', 'khẩu (口)'],
  '汉': ['chấm thủy (氵)', 'hựu (又)'],
  '很': ['xích (彳)'],
  '太': ['đại (大)'],
  '都': ['ấp (阝)'],
  '也': ['ất (乙)'],
  '这': ['sước (辶)', 'văn (文)'],
  '那': ['ấp (阝)'],
  '谁': ['ngôn (讠)', 'chuy (隹)'],
  '什': ['nhân đứng (亻)', 'thập (十)'],
  '么': ['phiệt (丿)'],
  '哪': ['khẩu (口)', 'ấp (阝)'],
  '里': ['lý (里)'],
  '上': ['nhất (一)'],
  '下': ['nhất (一)'],
  '前': ['đao (刂)', 'nguyệt (月)'],
  '后': ['khẩu (口)'],
  '一': ['nhất (一)'],
  '二': ['nhị (二)'],
  '三': ['nhất (一)'],
  '四': ['vi (囗)'],
  '五': ['nhị (二)'],
  '六': ['đầu (亠)', 'bát (八)'],
  '七': ['nhất (一)'],
  '八': ['bát (八)'],
  '九': ['phiệt (丿)'],
  '十': ['thập (十)'],
  '百': ['bạch (白)'],
  '千': ['thập (十)'],
  '万': ['nhất (一)'],
};

/**
 * Best-effort radical detection for a Chinese word.
 */
export function detectRadicals(hanzi: string): string {
  const chars = Array.from(hanzi).filter((ch) => /[\u4e00-\u9fff]/.test(ch));
  const seen = new Set<string>();
  const found: string[] = [];

  for (const ch of chars) {
    const rads = CHAR_RADICAL_MAP[ch];
    if (rads) {
      for (const r of rads) {
        if (!seen.has(r)) {
          seen.add(r);
          found.push(r);
        }
      }
    }
  }

  if (found.length === 0) return '';
  return `bộ ${found.join(', ')}`;
}

/**
 * Parses a radical string like "bộ nguyệt (月), tiểu (小)" into tag parts.
 */
export function parseRadicalParts(radicals: string): Array<{ prefix: string; char: string; suffix: string }> {
  if (!radicals || !radicals.trim()) return [];
  return radicals
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((part) => {
      const match = part.match(/^(.*?)\(([^)]+)\)(.*)$/);
      if (match) {
        return { prefix: `${match[1]}(`, char: match[2], suffix: `)${match[3]}` };
      }
      return { prefix: part, char: '', suffix: '' };
    });
}
