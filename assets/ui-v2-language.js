/* Local-only UI preference. Never translate or rewrite official source text. */
(function(){
  'use strict';
  const codes=['zh-Hant','zh-Hans','en','ko'];
  const key='chasing-ui-language';
  const labels={
    "全部":["全部", "All", "전체"],
    "待確認":["待确认", "To be confirmed", "미확정"],
    "演唱會":["演唱会", "Concert", "콘서트"],
    "簽售會":["签售会", "Fansign", "팬사인회"],
    "粉絲見面會":["粉丝见面会", "Fan meeting", "팬미팅"],
    "快閃店":["快闪店", "Pop-up", "팝업"],
    "頒獎禮":["颁奖礼", "Awards", "시상식"],
    "音樂節":["音乐节", "Music festival", "음악 축제"],
    "周邊發售":["周边发售", "Merch release", "굿즈 출시"],
    "打歌舞台":["打歌舞台", "Music show", "음악 방송"],
    "年末舞台":["年末舞台", "Year-end show", "연말 무대"],
    "子場次":["子场次", "Sessions", "회차"],
    "官方公告":["官方公告", "Official notice", "공식 공지"],
    "官方入口待核":["官方入口待核", "Official link unverified", "공식 링크 미확인"],
    "票務連結":["票务链接", "Ticket link", "예매 링크"],
    "參考來源（官方入口待核）":["参考来源（官方入口待核）", "Reference (official link unverified)", "참고 출처 (공식 링크 미확인)"],
    "按場館名稱搜尋":["按场馆名称搜索", "Search by venue name", "공연장 이름으로 검색"],
    "SBS 官方公告":["SBS 官方公告", "SBS official notice", "SBS 공식 공지"],
    "日本官方公告":["日本官方公告", "Official Japan notice", "일본 공식 공지"],
    "WithLIVE 抽選入口":["WithLIVE 抽选入口", "WithLIVE lottery", "WithLIVE 추첨"],
    "WithLIVE 電子票":["WithLIVE 电子票", "WithLIVE e-ticket", "WithLIVE 전자 티켓"],
    "Melon Ticket 官方售票":["Melon Ticket 官方售票", "Official Melon Ticket booking", "Melon Ticket 공식 예매"],
    "Melon 官方公售公告 13340":["Melon 官方公售公告 13340", "Melon general sale notice 13340", "Melon 일반 예매 공지 13340"],
    "已儲存本機暱稱":["已保存本机昵称", "Nickname saved on this device", "이 기기에 닉네임을 저장했습니다"],
    "暱稱未儲存，請檢查本機儲存空間":["昵称未保存，请检查本机存储空间", "Nickname not saved. Check local storage.", "닉네임을 저장하지 못했습니다. 저장 공간을 확인하세요."],
    "已更新本機頭像":["已更新本机头像", "Avatar updated on this device", "이 기기의 프로필 사진을 변경했습니다"],
    "請選擇不超過 2 MB 的 JPG、PNG、WebP 或 GIF":["请选择不超过 2 MB 的 JPG、PNG、WebP 或 GIF", "Choose a JPG, PNG, WebP, or GIF up to 2 MB.", "2 MB 이하의 JPG, PNG, WebP 또는 GIF를 선택하세요."],
    "無法讀取這張圖片":["无法读取这张图片", "Unable to read this image", "이미지를 읽을 수 없습니다"],
    "無法開啟這張圖片":["无法打开这张图片", "Unable to open this image", "이미지를 열 수 없습니다"],
    "頭像未儲存，請選擇較小的圖片":["头像未保存，请选择较小的图片", "Avatar not saved. Choose a smaller image.", "프로필 사진을 저장하지 못했습니다. 더 작은 이미지를 선택하세요."],
    "本月暫無行程":["本月暂无行程", "No events this month", "이번 달 일정이 없습니다"],
    "所選藝人本月暫無行程":["所选艺人本月暂无行程", "No events this month for the selected artists", "선택한 아티스트의 이번 달 일정이 없습니다"],
    "本月首個行程":["本月首个行程", "First event this month", "이번 달 첫 일정"],
    "{count} 個行程":["{count} 个行程", "{count} events", "일정 {count}건"],
    "關閉":["关闭", "Close", "닫기"],
    "沒有找到相關行程，試試成員名、城市或活動類型。":["没有找到相关行程，试试成员名、城市或活动类型。", "No matching events. Try a member, city, or event type.", "일치하는 일정이 없습니다. 멤버, 도시 또는 행사 유형으로 검색하세요."],
    "主要導覽":["主导航", "Main navigation", "주 메뉴"],
    "首頁":["首页", "Home", "홈"],
    "藝人":["艺人", "Artists", "아티스트"],
    "時間軸":["时间轴", "Timeline", "타임라인"],
    "場館":["场馆", "Venues", "공연장"],
    "我的計畫":["我的计划", "My Plan", "내 일정"],
    "‹ 我的計畫":["‹ 我的计划", "‹ My Plan", "‹ 내 일정"],
    "近期活動":["近期活动", "Upcoming events", "예정된 행사"],
    "查看時間軸 →":["查看时间轴 →", "View timeline →", "타임라인 보기 →"],
    "搜尋團體、活動或場館":["搜索团体、活动或场馆", "Search groups, events, or venues", "그룹, 행사 또는 공연장 검색"],
    "篩選":["筛选", "Filters", "필터"],
    "全部藝人":["全部艺人", "All artists", "모든 아티스트"],
    "全部地區":["全部地区", "All regions", "모든 지역"],
    "韓國":["韩国", "South Korea", "한국"],
    "亞洲":["亚洲", "Asia", "아시아"],
    "全球":["全球", "Global", "전체"],
    "全部時間":["全部时间", "Any date", "모든 날짜"],
    "未來 7 天":["未来 7 天", "Next 7 days", "향후 7일"],
    "未來 30 天":["未来 30 天", "Next 30 days", "향후 30일"],
    "未來 90 天":["未来 90 天", "Next 90 days", "향후 90일"],
    "過去 30 天":["过去 30 天", "Past 30 days", "지난 30일"],
    "過去 90 天":["过去 90 天", "Past 90 days", "지난 90일"],
    "只看收藏":["只看收藏", "Saved only", "저장한 일정만"],
    "清除篩選":["清除筛选", "Clear filters", "필터 초기화"],
    "載入更多":["加载更多", "Load more", "더 보기"],
    "票務公告":["票务公告", "Ticket notices", "예매 공지"],
    "藝人名錄":["艺人名录", "Artist directory", "아티스트 목록"],
    "搜尋藝人":["搜索艺人", "Search artists", "아티스트 검색"],
    "搜尋場館或城市":["搜索场馆或城市", "Search venues or cities", "공연장 또는 도시 검색"],
    "地點索引":["地点索引", "Venue index", "공연장 목록"],
    "完整行程日曆":["完整行程日历", "Full calendar", "전체 달력"],
    "設定":["设置", "Settings", "설정"],
    "已收藏行程":["已收藏行程", "Saved events", "저장한 일정"],
    "顯示":["显示", "Display", "화면"],
    "介面語言":["界面语言", "Interface language", "화면 언어"],
    "只在此裝置保存，不同步至雲端。":["只在此设备保存，不同步至云端。", "Saved on this device only. Not synced.", "이 기기에만 저장되며 동기화되지 않습니다."],
    "介面語言已切換，但這次未能保存。":["界面语言已切换，但这次未能保存。", "Language changed, but the preference could not be saved.", "언어는 변경되었지만 설정을 저장하지 못했습니다."],
    "深色模式":["深色模式", "Dark mode", "다크 모드"],
    "切換深色模式":["切换深色模式", "Toggle dark mode", "다크 모드 전환"],
    "本機個人資料":["本机个人资料", "Local profile", "기기 내 프로필"],
    "選擇頭像":["选择头像", "Choose avatar", "프로필 사진 선택"],
    "暱稱":["昵称", "Nickname", "닉네임"],
    "儲存暱稱":["保存昵称", "Save nickname", "닉네임 저장"],
    "本機資料":["本机数据", "Local data", "기기 내 데이터"],
    "匯出資料庫":["导出数据库", "Export database", "데이터베이스 내보내기"],
    "包含目前載入的藝人與行程資料":["包含当前加载的艺人和行程数据", "Includes the loaded artists and events", "불러온 아티스트와 일정 포함"],
    "匯出 JSON":["导出 JSON", "Export JSON", "JSON 내보내기"],
    "安全提示":["安全提示", "Safety tips", "안전 안내"],
    "發現假票、黃牛、詐騙線索":["发现假票、黄牛、诈骗线索", "Spot fake tickets, scalping, and scams", "위조 티켓, 암표 및 사기 주의"],
    "查看":["查看", "View", "보기"],
    "帳號與同步":["账号与同步", "Account and sync", "계정 및 동기화"],
    "帳號與雲端同步不可用 · 收藏僅儲存在這台裝置":["账号与云同步不可用 · 收藏仅保存在此设备", "Account and cloud sync unavailable · Favorites stay on this device", "계정과 클라우드 동기화를 사용할 수 없습니다 · 즐겨찾기는 이 기기에만 저장됩니다"],
    "正在確認登入狀態":["正在确认登录状态", "Checking sign-in status", "로그인 상태 확인 중"],
    "尚未登入 · 本機收藏不受影響":["尚未登录 · 本机收藏不受影响", "Not signed in · Local favorites are unaffected", "로그인하지 않았습니다 · 기기의 즐겨찾기는 유지됩니다"],
    "同步中":["同步中", "Syncing", "동기화 중"],
    "同步失敗 · 本機收藏仍保留":["同步失败 · 本机收藏仍保留", "Sync failed · Local favorites are kept", "동기화 실패 · 기기의 즐겨찾기는 유지됩니다"],
    "雲端同步完成":["云同步完成", "Cloud sync complete", "클라우드 동기화 완료"],
    "已登入 · 尚無同步結果":["已登录 · 暂无同步结果", "Signed in · No sync result yet", "로그인됨 · 아직 동기화 결과 없음"],
    "離線 · 仍可查看本機收藏":["离线 · 仍可查看本机收藏", "Offline · Local favorites are available", "오프라인 · 기기의 즐겨찾기를 볼 수 있습니다"],
    "登入":["登录", "Sign in", "로그인"],
    "註冊":["注册", "Register", "가입"],
    "找回密碼":["找回密码", "Reset password", "비밀번호 재설정"],
    "帳號管理":["账号管理", "Manage account", "계정 관리"],
    "編輯個人資料":["编辑个人资料", "Edit profile", "프로필 수정"],
    "重試同步":["重试同步", "Retry sync", "다시 동기화"],
    "活動取消":["活动取消", "Event canceled", "행사 취소"],
    "活動延期":["活动延期", "Event postponed", "행사 연기"],
    "活動有變更":["活动有变更", "Event updated", "행사 변경"],
    "取消變更提醒":["取消变更提醒", "Turn off change alerts", "변경 알림 끄기"],
    "開啟變更提醒":["开启变更提醒", "Turn on change alerts", "변경 알림 켜기"],
    "子場次詳情":["子场次详情", "Session details", "회차 상세"],
    "演出藝人":["演出艺人", "Performing artists", "출연 아티스트"],
    "操作未完成，請稍後再試":["操作未完成，请稍后再试", "Action unavailable. Try again later.", "완료하지 못했습니다. 나중에 다시 시도해 주세요."],
    "留意主辦方最新公告":["留意主办方最新公告", "Check the organizer’s latest notice", "주최 측의 최신 공지를 확인하세요"],
    "關注":["关注", "Follow", "팔로우"],
    "取消關注":["取消关注", "Unfollow", "팔로우 취소"],
    "{artist} 成員":["{artist} 成员", "{artist} members", "{artist} 멤버"],
    "{artist} 行程":["{artist} 行程", "{artist} events", "{artist} 일정"],
    "尚無符合條件的正式藝人資料。":["暂无符合条件的正式艺人数据。", "No matching artists.", "조건에 맞는 아티스트가 없습니다."],
    "尚無近期正式行程。":["暂无近期正式行程。", "No upcoming confirmed events.", "확인된 예정 일정이 없습니다."],
    "過往行程":["过往行程", "Past events", "지난 일정"],
    "地圖 ↗":["地图 ↗", "Map ↗", "지도 ↗"],
    "導航 ↗":["导航 ↗", "Directions ↗", "길찾기 ↗"],
    "地區待官方確認":["地区待官方确认", "Location to be confirmed", "지역 미확정"],
    "未有可驗證地圖入口":["没有可核实的地图入口", "No verified map link", "확인된 지도 링크 없음"],
    "相關行程":["相关行程", "Related events", "관련 일정"],
    "正式行程沒有符合條件的具體地點。":["正式行程中没有符合条件的具体地点。", "No matching venues in the confirmed schedule.", "확인된 일정에 일치하는 공연장이 없습니다."],
    "日期與場次":["日期与场次", "Dates and sessions", "날짜 및 회차"],
    "沒有可用日期資料。":["没有可用日期数据。", "No dates available.", "표시할 날짜가 없습니다."],
    "尚無可放入時間軸的確認時間。":["暂无可放入时间轴的确认时间。", "No confirmed times for the timeline.", "타임라인에 표시할 확정 시간이 없습니다."],
    "時間未確認或另有子場次":["时间未确认或另有子场次", "Unconfirmed times or separate sessions", "미확정 시간 또는 별도 회차"],
    "本機收藏":["本机收藏", "Local favorites", "기기 내 즐겨찾기"],
    "收藏時的資料":["收藏时的数据", "Saved snapshot", "저장 당시 정보"],
    "目前行程":["当前行程", "Current event", "현재 일정"],
    "原活動快照缺失":["原活动快照缺失", "Original snapshot missing", "저장 당시 정보 없음"],
    "詳情":["详情", "Details", "상세"],
    "取消收藏":["取消收藏", "Remove favorite", "즐겨찾기 해제"],
    "無法解析的收藏項目":["无法读取的收藏项目", "Unreadable favorite", "읽을 수 없는 즐겨찾기"],
    "移除":["移除", "Remove", "삭제"],
    "尚無收藏。在活動詳情點「收藏」，就能在這裡找到。":["暂无收藏。在活动详情点击「收藏」，就能在这里找到。", "No favorites yet. Save an event from its details to see it here.", "즐겨찾기가 없습니다. 행사 상세에서 저장하면 여기에 표시됩니다."],
    "時間待官方確認":["时间待官方确认", "Time to be confirmed", "시간 미확정"],
    "場館待官方確認":["场馆待官方确认", "Venue to be confirmed", "공연장 미확정"],
    "活動名稱待官方確認":["活动名称待官方确认", "Event name to be confirmed", "행사명 미확정"],
    "未公布":["未公布", "Not announced", "미공개"],
    "待官方確認":["待官方确认", "To be confirmed by the organizer", "공식 확인 대기"],
    "待核實":["待核实", "Unverified", "확인 대기"],
    "待核":["待核", "Unverified", "확인 대기"],
    "找不到該行程":["找不到该行程", "Event not found", "일정을 찾을 수 없습니다"],
    "行程詳情":["行程详情", "Event details", "일정 상세"],
    "歷史快照 · 非目前行程":["历史快照 · 非当前行程", "Saved snapshot · Not the current event", "저장 당시 정보 · 현재 일정 아님"],
    "下一步":["下一步", "Next step", "다음 단계"],
    "截止時間：":["截止时间：", "Deadline:", "마감:"],
    "待重新確認":["待重新确认", "Awaiting reconfirmation", "재확인 대기"],
    "參與條件與活動時間":["参与条件与活动时间", "Eligibility and event time", "참여 조건 및 행사 시간"],
    "何時舉行？":["何时举行？", "When is it?", "언제 열리나요?"],
    "在哪裡舉行？":["在哪里举行？", "Where is it?", "어디서 열리나요?"],
    "誰可以參與？":["谁可以参与？", "Who can attend?", "누가 참여할 수 있나요?"],
    "場館與活動資訊":["场馆与活动信息", "Venue and event information", "공연장 및 행사 정보"],
    "地址":["地址", "Address", "주소"],
    "活動範圍":["活动范围", "Region", "지역"],
    "類型":["类型", "Type", "유형"],
    "簽售平台":["签售平台", "Fansign platform", "팬사인회 플랫폼"],
    "在地圖中查看 ↗":["在地图中查看 ↗", "View map ↗", "지도 보기 ↗"],
    "規劃路線 ↗":["规划路线 ↗", "Get directions ↗", "길찾기 ↗"],
    "場館位置待核實，暫不提供確定地圖導航與到場交通指引。":["场馆位置待核实，暂不提供确定地图导航和到场交通指引。", "Venue location is unverified. Confirmed directions are not available.", "공연장 위치 미확인으로 길찾기와 교통 안내를 제공하지 않습니다."],
    "到場交通指引":["到场交通指引", "Getting there", "교통 안내"],
    "活動說明與安全提示":["活动说明与安全提示", "Event notes and safety tips", "행사 안내 및 안전 수칙"],
    "入場必備清單":["入场必备清单", "Entry checklist", "입장 준비물"],
    "安全與防騙提示":["安全与防骗提示", "Safety and scam warnings", "안전 및 사기 주의"],
    "收藏":["收藏", "Save", "저장"],
    "加入日曆":["加入日历", "Add to calendar", "캘린더에 추가"],
    "分享":["分享", "Share", "공유"],
    "沒有符合條件的行程。":["没有符合条件的行程。", "No matching events.", "조건에 맞는 일정이 없습니다."],
    "離線且無快取行程，請連線後再試。":["离线且无缓存行程，请联网后重试。", "Offline and no cached events. Reconnect and try again.", "오프라인이며 저장된 일정이 없습니다. 연결 후 다시 시도해 주세요."],
    "你目前離線，顯示快取行程":["当前离线，显示缓存行程", "Offline · Showing cached events", "오프라인 · 저장된 일정 표시 중"],
    "快取時間：":["缓存时间：", "Cached at:", "저장 시간:"],
    "資料可能過期":["数据可能过期", "The information may be out of date", "정보가 오래되었을 수 있습니다"],
    "本機關注":["本机关注","Follow on this device","이 기기에서 팔로우"],
    "取消本機關注":["取消本机关注","Unfollow on this device","이 기기에서 팔로우 취소"],
    "本機關注不可用":["本机关注不可用","Local follows unavailable","기기 팔로우 사용 불가"],
    "已核實場館地圖":["已核实场馆地图", "Verified venue map", "확인된 공연장 지도"],
    "地圖需要連線，暫時無法顯示；地址與導航連結如下。":["地图需要连线，暂时无法显示；地址与导航连结如下。", "The map needs a connection and cannot be shown right now; the address and navigation links are below.", "지도는 인터넷 연결이 필요해 지금 표시할 수 없습니다. 주소와 길찾기 링크는 아래에 있습니다."],
    "尚無已核實場館地圖。":["尚无已核实场馆地图。", "No verified venue map yet.", "확인된 공연장 지도가 아직 없습니다."],
    "在 Naver 地圖中查看 ↗":["在 Naver 地图中查看 ↗", "View in Naver Map ↗", "네이버 지도에서 보기 ↗"],
    "兩隻手指移動地圖":["两只手指移动地图", "Use two fingers to move the map", "두 손가락으로 지도를 움직이세요"],
    "按住 Ctrl 並捲動以縮放地圖":["按住 Ctrl 并滚动以缩放地图", "Hold Ctrl and scroll to zoom the map", "Ctrl을 누른 채 스크롤해 지도를 확대하세요"],
    "按住 ⌘ 並捲動以縮放地圖":["按住 ⌘ 并滚动以缩放地图", "Hold ⌘ and scroll to zoom the map", "⌘를 누른 채 스크롤해 지도를 확대하세요"],
    "場外粉絲物料":["场外粉丝物料", "Fan-made goods outside the venue", "공연장 밖 팬 나눔"],
    "預告中":["预告中", "Announced", "예고 중"],
    "地點已公布":["地点已公布", "Location announced", "장소 공개됨"],
    "已發完":["已发完", "All gone", "소진 완료"],
    "已取消":["已取消", "Cancelled", "취소됨"],
    "免費派發":["免费派发", "Free", "무료 나눔"],
    "交換":["交换", "Trade", "교환"],
    "未核實":["未核实", "Unverified", "미확인"],
    "地點當日公布，請留意原帖更新。":["地点当日公布，请留意原帖更新。", "Location announced on the day — check the original post for updates.", "장소는 당일 공개됩니다. 원글 업데이트를 확인하세요."],
    "領取條件":["领取条件", "How to get it", "수령 조건"],
    "查看原帖 ↗":["查看原帖 ↗", "Original post ↗", "원글 보기 ↗"],
    "{count} 份":["{count} 份", "{count} sets", "{count}세트"],
    "更新於 {date}":["更新于 {date}", "Updated {date}", "{date} 업데이트"],
    "這場還沒有場外物料預告。":["这场还没有场外物料预告。", "No fan-made goods announced for this event yet.", "이 공연의 팬 나눔 예고가 아직 없습니다."],
    "投稿渠道準備中，暫時由編輯人工整理公開帖文。":["投稿渠道准备中，暂时由编辑人工整理公开帖文。", "Submissions are not open yet; for now the editor curates public posts by hand.", "제보 채널은 준비 중이며, 현재는 공개 게시물을 직접 정리하고 있습니다."],
    "只列公開地標，不提供任何人的即時定位；品項、地點與剩餘數量以原帖為準。":["只列公开地标，不提供任何人的即时定位；品项、地点与剩余数量以原帖为准。", "Public landmarks only, never anyone's live location. Items, place and remaining quantity follow the original post.", "공개된 랜드마크만 표시하며 누구의 실시간 위치도 제공하지 않습니다. 물품·장소·남은 수량은 원글이 기준입니다."],
    "FanHub 物料":["FanHub 物料", "FanHub", "FanHub 나눔"],
    "我的":["我的", "My Plan", "내 일정"],
    "粉絲提前預告的場外物料都在這裡：先看發什麼、怎麼領，具體地點多數當日才公布。":["粉丝提前预告的场外物料都在这里：先看发什么、怎么领，具体地点多数当日才公布。", "Fan-made goods announced ahead of each event: see what is being given out and how to get it. Exact spots are usually announced on the day.", "공연 전에 예고된 팬 나눔을 모았습니다. 무엇을 어떻게 받는지 먼저 확인하세요. 정확한 장소는 보통 당일 공개됩니다."],
    "怎麼投稿":["怎么投稿", "Submissions", "제보 방법"],
    "只收有公開預告帖的物料；現場隨緣派發不上站，一切以原帖為準。":["只收有公开预告帖的物料；现场随缘派发不上站，一切以原帖为准。", "Only goods with a public announcement post are listed; spontaneous handouts at the venue are not. The original post always wins.", "공개 예고 글이 있는 나눔만 싣습니다. 현장 즉석 나눔은 싣지 않으며, 모든 내용은 원글이 기준입니다."],
    "這場還沒有物料點。":["这场还没有物料点。", "No fan goods for this event yet.", "이 공연의 팬 나눔이 아직 없습니다."],
    "{count} 筆物料":["{count} 条物料", "{count} fan goods", "팬 나눔 {count}건"],
    "目前沒有未來活動。":["目前没有未来活动。", "No upcoming events right now.", "예정된 행사가 없습니다."],
    "物料資料暫時無法載入，請稍後重新整理。":["物料资料暂时无法加载，请稍后重新整理。", "Fan goods could not be loaded. Please refresh later.", "팬 나눔 정보를 불러오지 못했습니다. 잠시 후 새로고침하세요."],
    "活動載入中…":["活动加载中…", "Loading events…", "행사를 불러오는 중…"],
    "{count} 筆":["{count} 条", "{count} results", "{count}건"]
  };
  const valid=value=>codes.includes(value);
  let language='zh-Hant';
  try{const value=localStorage.getItem(key);if(valid(value))language=value;}catch(_){}
  document.documentElement.lang=language;
  function t(key,values){
    const row=Object.prototype.hasOwnProperty.call(labels,key)?labels[key]:null;
    const msg=row?.[codes.indexOf(language)-1]??key;
    return values?msg.replace(/\{(\w+)\}/g,(s,k)=>Object.prototype.hasOwnProperty.call(values,k)?String(values[k]):s):msg;
  }
  const attrs={'data-ui-text':null,'data-ui-placeholder':'placeholder','data-ui-aria':'aria-label'};
  const selector=Object.keys(attrs).map(k=>'['+k+']').join(',');
  function apply(root=document){
    const nodes=[...(root.matches?.(selector)?[root]:[]),...root.querySelectorAll(selector)];
    for(const node of nodes)for(const [marker,dest] of Object.entries(attrs)){
      if(!node.hasAttribute(marker))continue;
      const value=t(node.getAttribute(marker));
      if(dest)node.setAttribute(dest,value);
      else if(node.textContent!==value)node.textContent=value;
    }
  }
  window.ChasingLocale=Object.freeze({t,get language(){return language;},
    date(y,m,d){
      if(language==='zh-Hant'||language==='zh-Hans')return y+'年'+m+'月'+d+'日';
      // Source-local civil date: display only, never change time zone or event date.
      const value=new Date(0);value.setUTCFullYear(y,m-1,d);
      return new Intl.DateTimeFormat(language,{dateStyle:'medium',timeZone:'UTC'}).format(value);
    }
  });
  document.addEventListener('DOMContentLoaded',()=>{
    apply();
    const select=document.getElementById('uiV2Language');
    if(!select)return;
    select.value=language;
    const status=document.getElementById('uiV2LanguageStatus');
    status.textContent=t('只在此裝置保存，不同步至雲端。');
    select.addEventListener('change',()=>{
      if(!valid(select.value)){select.value=language;return;}
      language=select.value;
      document.documentElement.lang=language;
      let persisted=true;
      try{localStorage.setItem(key,language);}catch(_){persisted=false;}
      apply();
      status.textContent=t(persisted?'只在此裝置保存，不同步至雲端。':'介面語言已切換，但這次未能保存。');
      window.dispatchEvent(new Event('chasing-language-change'));
    });
    // Only explicit product labels opt in; never translate strings from a feed or profile.
    new MutationObserver(records=>{
      for(const record of records)for(const node of record.addedNodes)if(node.nodeType===1)apply(node);
    }).observe(document.body,{childList:true,subtree:true});
  });
})();
