export const SAMPLE_RESUME = `이준호 | 신입 백엔드 개발자
한국대학교 컴퓨터공학과 4학년 재학 (2022.03 - 현재)

컴퓨터공학을 전공하며, 일상의 작은 불편을 해결하는 웹 서비스를 만들고 있습니다. 사용자의 요청이 데이터로 이어지는 흐름을 이해하고, 함께 읽기 좋은 코드를 작성하려고 노력합니다.

[모아모아 프로젝트 / 2026.03 - 2026.06]
Spring Boot와 Java로 대학생 중고 거래 서비스의 백엔드를 개발했습니다.
REST API를 설계하고 상품 등록, 조회, 수정, 삭제 기능을 구현했습니다.
MySQL을 활용해 사용자와 상품 데이터를 설계하고 관리했습니다.
예외 처리와 입력값 검증을 적용하고, 주요 기능의 테스트를 작성했습니다.

[학과 동아리 홈페이지 / 2025.09 - 2025.12]
동아리원과 함께 행사 신청 페이지를 만들었습니다. 담당 기능의 요구사항을 정리하고 정기 회의에서 진행 상황을 공유했습니다. 오류가 발생하면 재현 과정을 기록하고 원인을 찾아 수정했습니다.

[교내 알고리즘 스터디 / 2025.03 - 2025.08]
주 1회 알고리즘 문제를 풀고 풀이 과정을 문서로 정리해 공유했습니다. 자료구조별 시간 복잡도를 비교하며 같은 문제를 다른 방식으로 다시 풀어 보았습니다.

[개인 학습 / 기술 스택]
Java, Spring Boot, JPA, MySQL을 주로 사용하고, Linux 서버에 개발 환경을 직접 구성해 애플리케이션을 실행해 보았습니다. AWS 배포는 아직 학습 중입니다.

[교내 해커톤 / 2025.11]
3인 팀에서 서버 개발을 맡아 이틀 동안 중고 물품 알림 서비스의 API를 만들었고, 장려상을 받았습니다.

새로운 기술을 배울 때는 작은 기능부터 직접 구현하고, 선택한 방법의 이유를 문서로 남기고 있습니다.`;

export const SAMPLE_RESUME_B = `이준호 | 컴퓨터공학과 3학년

학교 수업에서 Java 기초 문법을 배우고 콘솔 계산기 과제를 구현했습니다.
웹 개발 백엔드 직무에 관심이 있어 앞으로 Spring 프레임워크를 공부할 예정입니다.
팀 프로젝트에서 화면 자료 조사를 맡아 발표했습니다.`;

export const SAMPLE_FILE_TEXTS = {
  pdf: {
    name: '이준호_백엔드_이력서.pdf',
    text: SAMPLE_RESUME,
  },
  docx: {
    name: '이준호_개발자_이력서.docx',
    text: `${SAMPLE_RESUME}\n\n[협업 기록]\n기능별 브랜치를 나누고 PR 코드 리뷰로 팀원과 협업했습니다.`,
  },
};

export const BACKEND_REQUIREMENTS = [
  { id: 'spring', text: 'Java / Spring Boot 기반 개발 경험', type: '필수', keywords: ['Spring Boot'], question: 'Spring Boot로 어떤 서비스를 만들었나요? 직접 맡았던 기능을 알려주세요.' },
  { id: 'api', text: 'REST API 설계 및 구현 경험', type: '필수', keywords: ['REST API'], question: '설계한 API의 기능과 직접 구현한 내용을 알려주세요.' },
  { id: 'sql', text: '관계형 데이터베이스 사용 경험', type: '필수', keywords: ['MySQL'], question: '어떤 데이터베이스를 사용했고 어떤 데이터를 관리했나요?' },
  { id: 'test', text: 'JUnit을 활용한 테스트 작성 경험', type: '우대', keywords: ['테스트', 'JUnit'], question: 'JUnit으로 테스트를 작성한 경험이 있나요? 어떤 동작을 검증했나요?' },
  { id: 'git', text: 'Git 브랜치와 PR 기반 협업 경험', type: '우대', keywords: ['브랜치', 'PR'], question: '팀 프로젝트에서 브랜치나 PR로 협업한 적이 있나요? 사용한 방식과 맡은 일을 적어주세요.' },
  { id: 'cert', text: '정보처리기사 자격 보유', type: '우대', keywords: ['정보처리기사'], question: '정보처리기사 자격을 취득했거나 준비하고 있나요? 현재 상태를 알려주세요.', cert: true },
];

const FRONTEND_REQUIREMENTS = [
  { id: 'react', text: 'React 기반 웹 서비스 개발 경험', type: '필수', keywords: ['React'], question: 'React로 어떤 컴포넌트나 화면을 구현했나요?' },
  { id: 'ts', text: 'TypeScript 정적 타입 적용 경험', type: '필수', keywords: ['TypeScript'], question: 'TypeScript를 적용하면서 해결했던 타입 설계 경험을 알려주세요.' },
  { id: 'prefer-early', text: '접근성(WAI-ARIA) 및 시맨틱 마크업 이해', type: '우대', keywords: ['접근성', '시맨틱'], question: '키보드 탐색이나 스크린리더를 고려해 마크업한 경험이 있나요?' },
  { id: 'css', text: '반응형 웹 레이아웃(CSS) 구현 경험', type: '필수', keywords: ['CSS', '반응형'], question: '모바일·태블릿·데스크톱 화면을 어떻게 대응했나요?' },
  { id: 'api-fe', text: 'REST API 비동기 연동 및 상태 관리 경험', type: '필수', keywords: ['REST API'], question: '서버 API 호출 중 로딩·오류 상태를 어떻게 처리했나요?' },
  { id: 'git-fe', text: 'Git 브랜치와 PR 기반 협업 경험', type: '필수', keywords: ['Git', '브랜치'], question: '프론트엔드 팀 협업에서 브랜치 전략이나 코드 리뷰를 어떻게 진행했나요?' },
  { id: 'doc', text: '구현 기술 선택 이유 및 트러블슈팅 문서화 경험', type: '필수', keywords: ['문서', '오류'], question: '문제를 해결한 과정이나 기술 선택 이유를 정리한 사례가 있나요?' },
  { id: 'test-fe', text: '프론트엔드 단위/E2E 테스트 작성 경험', type: '우대', keywords: ['테스트'], question: 'UI 동작이나 주요 기능을 테스트 코드로 검증한 적이 있나요?' },
  { id: 'perf', text: '웹 성능 및 번들 최적화 경험', type: '우대', keywords: ['성능', '최적화'], question: '렌더링 속도나 로딩 시간을 개선한 경험이 있나요?' },
  { id: 'next', text: 'Next.js 기반 SSR/SSG 구현 경험', type: '우대', keywords: ['Next.js'], question: 'Next.js를 활용한 라우팅이나 렌더링 경험을 알려주세요.' },
  { id: 'design-sys', text: '공통 UI 컴포넌트 또는 디자인 시스템 협업 경험', type: '우대', keywords: ['디자인'], question: '디자이너와 협업하거나 공통 컴포넌트를 설계한 경험이 있나요?' },
];

const DAYONE_REQUIREMENTS = [
  { id: 'java', text: 'Java / Spring 기반 웹 백엔드 개발 경험', type: '필수', keywords: ['Java', 'Spring'], question: 'Java와 Spring으로 어떤 서버 기능을 구현했나요?' },
  { id: 'api', text: 'REST API 설계 및 연동 경험', type: '필수', keywords: ['REST API'], question: '설계하거나 연동한 API의 주요 기능을 알려주세요.' },
  { id: 'db', text: 'SQL 및 관계형 DB 테이블 설계 경험', type: '필수', keywords: ['MySQL', 'SQL'], question: '관계형 데이터베이스에서 어떤 테이블을 설계하고 다뤘나요?' },
  { id: 'cs', text: '자료구조·알고리즘 기초 지식', type: '필수', keywords: ['알고리즘', '자료구조'], question: '자료구조나 알고리즘을 직접 구현하거나 비교해 본 경험을 알려주세요.' },
  { id: 'deploy', text: 'Linux / AWS 환경 배포 및 운영 경험', type: '우대', keywords: ['Linux', 'AWS'], question: '서버를 직접 배포하거나 운영해 본 경험이 있나요?' },
  { id: 'trouble', text: '로그 분석 및 오류 트러블슈팅 경험', type: '우대', keywords: ['오류', '원인'], question: '개발 중 발생한 오류를 추적해 해결한 사례를 알려주세요.' },
  { id: 'jpa', text: 'JPA 등 ORM 기반 데이터 접근 경험', type: '우대', keywords: ['JPA'], question: 'JPA로 어떤 엔티티를 설계하고 어떤 쿼리를 작성했나요?' },
  { id: 'test', text: '단위 테스트 작성 경험', type: '우대', keywords: ['테스트'], question: '어떤 기능을 어떤 방식으로 테스트했는지 알려주세요.' },
  { id: 'git', text: 'Git 브랜치 전략과 코드 리뷰 협업 경험', type: '우대', keywords: ['Git', '브랜치'], question: '브랜치를 나누거나 코드 리뷰로 협업한 경험을 알려주세요.' },
];

const requirement = (id, text, keywords) => ({ id, text, keywords, type: '필수', question: `${text}과 관련해 직접 해본 일을 알려주세요.` });

export const JOBS = [
  { id: 'moa', company: '모아랩', title: '백엔드 개발자', role: '백엔드', level: '신입', initials: 'm', color: 'lime', location: '서울 성수', source: '직무 체험 예시', sourceUrl: null, endAt: '2026-12-03', tags: ['Java', 'Spring Boot', 'MySQL'], description: '중고 거래와 동네 커뮤니티를 잇는 서비스를 만드는 7명 규모 스타트업이에요. 신입 백엔드 개발자 2명을 뽑고, 입사 후 첫 3개월은 멘토와 함께 API 하나를 설계부터 배포까지 맡아요.', requirements: BACKEND_REQUIREMENTS },
  { id: 'loop', company: '루프스튜디오', title: '프론트엔드 개발자', role: '프론트엔드', level: '신입·인턴', initials: 'lo', color: 'lilac', location: '서울 강남', source: '직무 체험 예시', sourceUrl: null, endAt: '2026-11-20', tags: ['React', 'TypeScript', 'CSS'], description: '접근성을 먼저 생각하는 웹 서비스를 만드는 디자인·프론트엔드 중심 팀이에요. 신입·인턴 1명을 뽑고, 디자이너와 매주 화면을 함께 리뷰하며 공통 컴포넌트를 키워 가요.', requirements: FRONTEND_REQUIREMENTS },
  { id: 'forest', company: '작은숲', title: '앱 개발 인턴', role: '앱', level: '인턴', initials: 'f', color: 'mint', location: '서울 마포', source: '직무 체험 예시', sourceUrl: null, endAt: null, tags: ['Flutter', 'Dart', 'Git'], description: '하루 루틴을 기록하는 모바일 앱을 만드는 팀이에요. 3개월 인턴십 동안 Flutter 앱의 화면 하나를 맡아 스토어 출시까지 경험해 볼 수 있어요.', requirements: [requirement('flutter', 'Flutter 앱 개발 경험', ['Flutter']), requirement('dart', 'Dart 언어 사용 경험', ['Dart']), requirement('git', 'Git 기반 협업 경험', ['Git']), requirement('rest', 'REST API 연동 및 비동기 처리 경험', ['REST API']), { ...requirement('responsive', '다양한 화면 크기에 대응하는 반응형 UI 구현 경험', ['반응형']), type: '우대' }] },
  { id: 'orot', company: '오롯데이터', title: '데이터 엔지니어', role: '데이터', level: '신입', initials: 'or', color: 'coral', location: '서울 금천', source: '잡알리오 (시연 예시)', sourceUrl: 'https://job.alio.go.kr', endAt: '2026-11-19', tags: ['Python', 'SQL', '데이터'], description: '공공 데이터를 모아 분석하는 데이터 팀이에요. 신입 데이터 엔지니어 1명을 뽑으며, 자격요건 본문이 공고 원문에만 있어 요건을 직접 붙여넣어 확인하는 공고예요.', missingQualifications: true, requirements: [] },
  { id: 'dayone', company: '데이원소프트', title: '주니어 백엔드 개발자', role: '백엔드', level: '신입', initials: 'd1', color: 'pink', location: '서울 구로', source: '잡알리오 (시연 예시)', sourceUrl: 'https://job.alio.go.kr', endAt: '2026-11-18', tags: ['Java', 'Spring', 'REST API'], description: '10년 넘게 금융 서비스의 백엔드를 운영해 온 소프트웨어 회사예요. 주니어 개발자 2명을 뽑고, 장애 대응과 배포를 선배와 함께 경험하며 서비스 운영을 배우게 돼요.', requirements: DAYONE_REQUIREMENTS },
];

export const VERDICTS = ['충족', '부분', '부족', '확인 필요'];
export const VERDICT_CLASS = { '충족': 'met', '부분': 'partial', '부족': 'gap', '확인 필요': 'unknown' };
