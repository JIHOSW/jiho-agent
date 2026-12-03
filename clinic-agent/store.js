// 화면과 에이전트가 함께 쓰는 상태. 브라우저에서는 localStorage에 저장한다(막혀 있어도 동작).
(function (g) {
  'use strict';
  const KEY = 'clinic-agent-v1';
  const blank = () => ({cls: {}, replies: {}, fails: {}, human: {}, faqSeen: {}, bookings: [], chats: {}, logs: {}});

  function createStore(D, E, storage) {
    let S = blank();
    try { const saved = storage && JSON.parse(storage.getItem(KEY) || 'null'); if (saved) S = Object.assign(blank(), saved); } catch (e) { /* 저장소가 막혀 있으면 새로 시작 */ }
    const Store = {
      get S() { return S; },
      save() { try { storage && storage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* 저장 실패해도 화면은 계속 */ } },
      reset() { S = blank(); Store.save(); },
      today: () => D.TODAY,
      faq: () => D.FAQ,
      inquiries: () => D.INQUIRIES,
      inquiry(id) { const x = D.INQUIRIES.find(q => q.id === id); if (!x) throw new Error('그런 문의가 없습니다: ' + id); return x; },
      chat: id => (S.chats[id] = S.chats[id] || []),
      log: id => (S.logs[id] = S.logs[id] || []),
      cls: id => S.cls[id],
      classify(id, {procedure, urgency, wants_booking, reason}) { S.cls[id] = {procedure, urgency, wants_booking: !!wants_booking, reason}; Store.save(); },
      noteFaq(id, ids) { S.faqSeen[id] = [...new Set([...(S.faqSeen[id] || []), ...ids])]; },
      readFaq: id => S.faqSeen[id] || [],
      failReply: id => (S.fails[id] = (S.fails[id] || 0) + 1),
      needsHuman(id) { S.human[id] = true; Store.save(); },
      recordReply(id, r) { S.replies[id] = r; if (r.status === 'sent') delete S.human[id]; Store.save(); },
      booked: () => [...D.BOOKED, ...S.bookings.map(b => b.slot)],
      bookingsOf: name => S.bookings.filter(b => b.name === name).map(b => b.slot),
      book(slot, name, inquiry) {
        if (Store.booked().includes(slot)) throw new Error('이미 찬 시간입니다: ' + slot);
        const reminder = E.reminderFor(slot, name);
        S.bookings.push({slot, name, inquiry, reminder});
        Store.save();
        return reminder;
      },
      cancel(slot) { S.bookings = S.bookings.filter(b => b.slot !== slot); Store.save(); }, // 리마인드도 예약에 붙어 있어 같이 사라진다
      // 발송 예정 메시지: 예약 리마인드 + 수술 환자 사후관리, 오늘 이후만 시간순
      queue: () => [...S.bookings.map(b => b.reminder), ...D.SURGERIES.flatMap(E.aftercarePlan)].filter(m => m.at.slice(0, 10) >= D.TODAY).sort((a, b) => a.at.localeCompare(b.at)),
      status(id) {
        const r = S.replies[id];
        if (r && r.status === 'sent') return '답변 완료';
        if (S.human[id]) return '직접 답변 필요';
        if (r && r.status === 'rejected') return '반려됨';
        return S.cls[id] ? '처리 중' : '새 문의';
      },
    };
    return Store;
  }

  g.ClinicStore = {createStore, KEY};
})(typeof window !== 'undefined' ? window : globalThis);
