// statisticsTour.js — 統計導覽
// #U08 導覽功能 (Onboarding & Feature Tour)
export const statisticsTour = {
    id: 'statistics',
    steps: [
        {
            target: '#stats-period-label',
            title: '切換期間',
            body: '用左右箭頭看前一週、前一個月或前一年，下面的金額、長條圖、分類占比與月曆都會一起換。',
            position: 'bottom',
        },
        {
            target: '#stats-calendar-container',
            title: '行事曆金流檢視',
            body: '月曆每格是當天的收支總額，點日期可以看當天的完整明細。',
            position: 'top',
        },
    ],
}

