// debtsTour.js — 欠款管理導覽
// #U08 導覽功能 (Onboarding & Feature Tour)
export const debtsTour = {
    id: 'debts',
    toggle: {
        title: '欠款管理已開啟',
        body: '現在你可以記錄誰欠你錢或你欠誰錢，設定還款計畫，系統自動追蹤餘額與結清狀態。',
        goto: '#debts',
        gotoLabel: '去管理欠款',
    },
    steps: [
        {
            target: '#summary-cards-container',
            title: '欠款與借貸總覽',
            body: '頂部顯示「別人欠我」與「我欠別人」的總額。',
            position: 'bottom',
        },
        {
            target: '#add-debt-btn',
            title: '獨立新增欠款',
            body: '點擊「+」按鈕可直接建立一筆單純的借貸紀錄，填入對象、金額與日期；對方還不是聯絡人也能直接輸入名字。',
            position: 'top',
        },
        {
            target: '#show-summary-table-btn',
            title: '聯絡人欠款總表',
            body: '點擊可看每個人欠你或你欠他多少。',
            position: 'top',
        },
        {
            target: '#debt-list-container',
            title: '欠款列表與結清',
            body: '點「收款」或「還款」記下付款，預設全額，也能改成部分金額。點整列可看付款紀錄、編輯或刪除。',
            position: 'top',
        },
        {
            target: '#toggle-debt-btn',
            goto: '#add',
            title: '記帳頁快速標記欠款',
            body: '在新增收支時，點金額下方的「欠款」，就能把這筆消費同時記成欠款，也能直接收款或還款。',
            position: 'bottom',
        },
        {
            target: '#debt-panel',
            expand: '#toggle-debt-btn',
            title: '設定借貸方向與聯絡人',
            body: '選擇誰欠誰，再輸入名字或點選聯絡人：\n•「別人欠我」：如替朋友代墊餐費，同時記錄支出並建立應收欠款。\n•「我欠別人」：如朋友替你付錢，自動建立應付欠款。\n按 ✓ 後，儲存這筆紀錄時就會一起建立欠款。',
            position: 'bottom',
        },
    ],
}

