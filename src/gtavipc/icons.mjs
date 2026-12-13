export const art={
 box:'<path d="m3 7 9-5 9 5-9 5zM3 7v10l9 5 9-5V7M12 12v10M7.5 4.5l9 5"/>',
 launch:'<path d="M14 4c3-1 5-1 7-1 0 3 0 6-2 9l-6 6-7-7zM6 11l-3 1 1-5 6-2M13 18l-1 3 5-1 2-6M7 16c-2-1-4 1-4 5 4 0 6-2 5-4"/><circle cx="15.5" cy="8.5" r="2"/>',
 run:'<rect x="2.5" y="3.5" width="19" height="15" rx="2"/><path d="M8 22h8m-4-3v3m-3.5-15 6 3.7-6 3.8z"/>',
 download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>',
 people:'<circle cx="9" cy="8" r="3"/><path d="M2.5 20v-2a6.5 6.5 0 0 1 13 0v2M16 5a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3.5 5"/>',
 person:'<circle cx="12" cy="8" r="3.5"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',
 userdl:'<circle cx="9.5" cy="7" r="3.3"/><path d="M2 21v-2a7.5 7.5 0 0 1 11-6M18 12v9m-3-3 3 3 3-3"/>',
 disc:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2"/><path d="M5.5 11a7 7 0 0 1 5.5-5.5"/>',
 lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
 heart:'<path d="M20.7 5.8a5.3 5.3 0 0 0-7.5 0L12 7l-1.2-1.2a5.3 5.3 0 0 0-7.5 7.5L12 22l8.7-8.7a5.3 5.3 0 0 0 0-7.5z"/>',
 note:'<path fill="currentColor" stroke="none" d="M14 2h3.2c.2 2.2 1.7 4.3 4.5 4.7v3.2a8.1 8.1 0 0 1-4.5-1.5v7.2a6.2 6.2 0 1 1-6.2-6.2h.9v3.3a3 3 0 1 0 2.1 2.9z"/>',
 wa:'<path d="M21 11.8a9.1 9.1 0 0 1-13.5 8L3 21l1.2-4.3A9.1 9.1 0 1 1 21 11.8z"/><path d="M8.2 7.4c-.8 1.3-.5 2.7.7 4.4 1.5 2.2 4.1 4.2 6.5 4.1.8 0 1.5-.6 1.6-1.5l-2.6-1.3-.9 1c-1.6-.6-3.1-2.1-3.8-3.5l.8-1-1.1-2.5z"/>',
 info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.5"/>',
 menu:'<path d="M3 6h18M3 12h18M3 18h18"/>',
 windows:'<path fill="currentColor" stroke="none" d="M2 5.1 10 4v7.3H2zm9.5-1.4L22 2.2v9.1H11.5zM2 12.8h8V20l-8-1.1zm9.5 0H22v9l-10.5-1.5z"/>'
};
export const icon=(id)=>'<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+art[id]+'</svg>';
