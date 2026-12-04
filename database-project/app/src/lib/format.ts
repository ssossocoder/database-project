export type ComparisonStatus = 'comparable' | 'no_trades' | 'not_comparable' | 'not_collected';

export const statusMeta: Record<ComparisonStatus, { label: string; tone: string; help: string }> = {
  comparable: { label: '비교 가능', tone: 'ok', help: '조건에 맞는 거래가 있음' },
  no_trades: { label: '거래 0건', tone: 'zero', help: '조건을 모두 확인했고 해당 거래가 없음' },
  not_comparable: { label: '비교 불가', tone: 'warn', help: '전용면적 또는 주소(법정동) 미확인' },
  not_collected: { label: '미수집', tone: 'idle', help: '비교 기간의 거래를 아직 수집하지 않음' },
};

export function eok(won: string | number | null | undefined, digits = 2): string {
  if (won === null || won === undefined || won === '') return '—';
  return `${(Number(won) / 1e8).toFixed(digits)}억`;
}

export function manwon(won: string | number | null | undefined): string {
  if (won === null || won === undefined || won === '') return '—';
  return `${Math.round(Number(won) / 1e4).toLocaleString('ko-KR')}만원`;
}

export function num(value: string | number | null | undefined, digits = 0): string {
  if (value === null || value === undefined || value === '') return '—';
  return Number(value).toLocaleString('ko-KR', { maximumFractionDigits: digits, minimumFractionDigits: digits });
}

export function dateTime(value: string | Date | null | undefined): string {
  if (!value) return '—';
  return new Date(value).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

export const areaBasisLabel: Record<string, string> = {
  verified: '확인(공고)',
  inferred: '추정(규칙)',
  unverified: '미확인',
};

/** Disclose estimated comparison inputs next to a usable median, not as a generic area label. */
export function comparisonAreaNote(
  areaBasis: string | null | undefined,
  status: string | null | undefined,
  median: string | number | null | undefined,
): string | null {
  if (areaBasis !== 'inferred' || status !== 'comparable' || median == null) return null;
  const value = Number(median);
  return Number.isFinite(value) && value > 0 ? '추정 면적 기준' : null;
}

export const supplyCategoryLabel: Record<string, string> = {
  general: '일반', special_multichild: '다자녀', special_newlywed: '신혼부부', special_first_life: '생애최초',
  special_old_parent: '노부모', special_institution: '기관추천', special_transfer: '이전기관', special_youth: '청년',
  special_newborn: '신생아', special_etc: '기타',
};

// ── 사용자 화면용 ─────────────────────────────────────
export type Phase = 'open' | 'upcoming' | 'closed';
export const phaseLabel: Record<Phase, string> = { open: '접수 중', upcoming: '접수 예정', closed: '접수 마감' };

export function dday(from: string, to: string | null): string {
  if (!to) return '';
  const diff = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
  return diff === 0 ? 'D-DAY' : diff > 0 ? `D-${diff}` : `D+${-diff}`;
}

/** 표본 수에 따른 신뢰도. 숫자가 적을수록 "참고만" 하도록 안내한다. */
export function confidence(n: number | null | undefined): { label: string; tone: string; help: string } {
  if (n === null || n === undefined) return { label: '비교 불가', tone: 'warn', help: '면적·주소 확인 또는 거래 수집이 끝나지 않았습니다' };
  if (n === 0) return { label: '거래 없음', tone: 'zero', help: '같은 동네·같은 평형의 거래가 비교 기간에 없었습니다' };
  if (n < 10) return { label: `표본 ${n}건 · 참고만`, tone: 'warn', help: '거래가 적어 중앙값이 크게 흔들릴 수 있습니다' };
  if (n < 30) return { label: `표본 ${n}건 · 보통`, tone: 'zero', help: '대략적인 수준 파악에 쓸 수 있습니다' };
  return { label: `표본 ${n}건 · 충분`, tone: 'ok', help: '비교에 충분한 거래가 있습니다' };
}

/** 분양가 ÷ 주변 중앙값 → 사용자 문장 */
export function ratioVerdict(ratio: number | null): { text: string; tone: string } {
  if (ratio === null || !Number.isFinite(ratio)) return { text: '비교할 수 없음', tone: 'idle' };
  if (ratio < 0.95) return { text: `주변 거래보다 ${Math.round((1 - ratio) * 100)}% 낮음`, tone: 'lo' };
  if (ratio <= 1.05) return { text: '주변 거래와 비슷함', tone: 'zero' };
  return { text: `주변 거래보다 ${Math.round((ratio - 1) * 100)}% 높음`, tone: 'hi' };
}

export function pyeong(m2: string | number | null | undefined): string {
  if (m2 === null || m2 === undefined || m2 === '') return '';
  return `${Math.round(Number(m2))}㎡`;
}

export function shortDong(fullName: string | null | undefined): string {
  return (fullName ?? '').replace(/^(서울특별시|경기도|인천광역시|부산광역시|대구광역시|광주광역시|대전광역시|울산광역시|세종특별자치시|강원특별자치도|충청북도|충청남도|전북특별자치도|전라남도|경상북도|경상남도|제주특별자치도)\s*/, '');
}
