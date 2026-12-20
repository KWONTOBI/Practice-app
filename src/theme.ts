// 크레용 테마: 색, 글씨체, 손으로 그린 듯한 테두리 모양
export const colors = {
  paper: '#FFF7E2', // 도화지
  card: '#FFFDF6',
  ink: '#3B2F2F', // 진한 갈색 크레용 (검정보다 부드러움)
  inkSoft: '#7A6A5F',
  hint: '#BCAE9F', // 입력칸 안내 글씨 (흐리게)
  red: '#E4572E',
  orange: '#FF9F1C',
  yellow: '#FFD166',
  green: '#6BCB77',
  blue: '#4D96FF',
  sky: '#BDE0FE',
  pink: '#FF8FAB',
  purple: '#9B5DE5',
};

// 칩·버튼 색을 돌아가며 써서 크레용 상자처럼 알록달록하게
export const crayonPalette = [colors.yellow, colors.sky, colors.pink, '#C1F2B0', '#E2C6FF', '#FFC9A3'];

export const fonts = {
  regular: 'Gaegu_400Regular',
  bold: 'Gaegu_700Bold',
};

// 모서리마다 둥근 정도를 다르게 해서 손으로 그린 느낌
export const wobbly = (n = 0) => {
  const r = [[18, 9, 20, 11], [10, 20, 12, 18], [16, 12, 9, 21]][n % 3];
  return { borderTopLeftRadius: r[0], borderTopRightRadius: r[1], borderBottomRightRadius: r[2], borderBottomLeftRadius: r[3] };
};

// 아이패드·맥처럼 넓은 화면에서 내용이 너무 길게 늘어나지 않도록 가운데 기둥의 최대 폭
export const MAX_CONTENT_WIDTH = 760;
