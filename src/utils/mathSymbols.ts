export interface QuickMathSymbol {
  label: string;
  snippet: string;
  title: string;
}

export const QUICK_MATH_SYMBOLS: QuickMathSymbol[] = [
  { label: 'a/b', snippet: '\\frac{a}{b}', title: '분수' },
  { label: '√x', snippet: '\\sqrt{x}', title: '제곱근' },
  { label: 'xⁿ', snippet: 'x^{n}', title: '위첨자/거듭제곱' },
  { label: 'xᵢ', snippet: 'x_{i}', title: '아래첨자' },
  { label: '∑', snippet: '\\sum_{i=1}^{n}', title: '시그마 합' },
  { label: '∫', snippet: '\\int_{a}^{b} f(x)\\,dx', title: '정적분' },
  { label: 'lim', snippet: '\\lim_{x \\to \\infty}', title: '극한' },
  { label: '행렬', snippet: '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}', title: '2×2 행렬' },
  { label: 'α', snippet: '\\alpha', title: '알파' },
  { label: 'β', snippet: '\\beta', title: '베타' },
  { label: 'θ', snippet: '\\theta', title: '세타' },
  { label: 'π', snippet: '\\pi', title: '파이' },
  { label: '∞', snippet: '\\infty', title: '무한대' },
  { label: '±', snippet: '\\pm', title: '플러스마이너스' },
  { label: '≠', snippet: '\\neq', title: '같지 않음' },
  { label: '≤', snippet: '\\le', title: '작거나 같음' },
  { label: '≥', snippet: '\\ge', title: '크거나 같음' },
  { label: '×', snippet: '\\times', title: '곱하기' },
  { label: '→', snippet: '\\rightarrow', title: '화살표' },
];
