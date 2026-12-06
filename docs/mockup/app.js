// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
// Khung dùng chung: dựng sidebar + topbar quanh <main> của từng trang, đổi Sáng/Tối, tab, ngăn kéo.
const P={
 '01':['Bàn làm việc','Con người','01-ban-lam-viec.html','inbox'],'02':['Bảng công việc','Con người','02-bang-cong-viec.html','columns'],
 '03':['Lịch','Con người','03-lich.html','calendar'],'04':['Tài liệu','Con người','04-tai-lieu.html','folder'],
 '05':['Cá nhân','Con người','05-ca-nhan.html','user'],'06':['Người dùng tổ chức','Con người','06-nguoi-dung-to-chuc.html','users'],
 '07':['Gửi hồ sơ','Quy trình','07-gui-ho-so.html','fileplus'],'09':['Quy trình','Quy trình','09-quy-trinh.html','flow'],
 '10':['Số liệu','Dữ liệu','10-so-lieu.html','bars'],'11':['Bản đồ cảm biến','Dữ liệu','11-ban-do-cam-bien.html','pin'],
 '12':['Dữ liệu của tổ chức','Dữ liệu','12-du-lieu-to-chuc.html','db'],'13':['Hỏi đáp tài liệu','Trí tuệ','13-hoi-dap-tai-lieu.html','help'],
 '14':['Trợ lý AI','Trí tuệ','14-tro-ly-ai.html','bot']};
const G=[['H · Con người','#10B981',['01','02','03','04','05','06']],['P · Quy trình','#0EA5E9',['07','09']],['D · Dữ liệu','#F59E0B',['10','11','12']],['I · Trí tuệ','#14B8A6',['13','14']]];
const IC={
 inbox:'<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
 columns:'<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18M15 3v18"/>',
 calendar:'<path d="M8 2v4M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/>',
 folder:'<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
 user:'<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
 users:'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
 fileplus:'<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4M12 18v-6M9 15h6"/>',
 flow:'<rect width="6" height="6" x="3" y="3" rx="1"/><path d="M6 9v3a3 3 0 0 0 3 3h5"/><circle cx="17" cy="15" r="3"/>',
 bars:'<path d="M12 20V10M18 20V4M6 20v-4"/>',
 pin:'<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
 db:'<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5V19A9 3 0 0 0 21 19V5M3 12A9 3 0 0 0 21 12"/>',
 help:'<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3M12 17h.01"/>',
 bot:'<path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2M20 14h2M15 13v2M9 13v2"/>',
 search:'<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
 sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
 moon:'<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
 panel:'<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/>',
 arrow:'<path d="M7 7h10v10M7 17 17 7"/>',
 x:'<path d="M18 6 6 18M6 6l12 12"/>',check:'<path d="M20 6 9 17l-5-5"/>',plus:'<path d="M5 12h14M12 5v14"/>',
 filter:'<polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>',
 right:'<path d="m9 18 6-6-6-6"/>',left:'<path d="m15 18-6-6 6-6"/>',down:'<path d="m6 9 6 6 6-6"/>',
 dl:'<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
 more:'<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
 clip:'<path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/>',
 send:'<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',up:'<path d="m18 15-6-6-6 6"/>',
 back:'<path d="m12 19-7-7 7-7M19 12H5"/>',
 cash:'<rect width="20" height="12" x="2" y="6" rx="2"/><circle cx="12" cy="12" r="2"/><path d="M6 12h.01M18 12h.01"/>',
 ftext:'<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4M10 9H8M16 13H8M16 17H8"/>',
 bag:'<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/>',
 shield:'<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>',
 person:'<circle cx="12" cy="8" r="4"/><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1"/>'};
const svg=n=>`<svg class="i" viewBox="0 0 24 24">${IC[n]||''}</svg>`;
function shell(){
 const id=document.body.dataset.p, B=id==='08'?'07':id, cur=P[B];
 const nav=G.map(([t,c,ids])=>`<div class="grp"><h4><s style="background:${c}"></s>${t}</h4><div class="tree">${ids.map(i=>`<a class="nav${i===B?' on':''}" href="${P[i][2]}">${svg(P[i][3])}${P[i][0]}</a>`).join('')}</div></div>`).join('');
 const crumbs=id==='08'?`<span>DX-OS</span><span>/</span><span>Quy trình</span><span>/</span><span>Gửi hồ sơ</span><span>/</span><b>Xin tạm ứng</b>`:`<span>DX-OS</span><span>/</span><span>${cur[1]}</span><span>/</span><b>${cur[0]}</b>`;
 const main=document.querySelector('main'); const page=main.outerHTML; 
 document.body.innerHTML=`<div class="shell"><aside class="side"><div class="logo"><b>DX</b>DX-OS</div>${nav}<div class="fold">${svg('panel')}</div></aside><div class="main"><header class="top"><div class="crumb">${crumbs}</div><label class="srch">${svg('search')}<input placeholder="Tìm kiếm..."><kbd>⌘K</kbd></label><div class="topr"><button class="ib" id="theme" aria-label="Sáng/Tối">${svg('sun')}</button><button class="lang">Tiếng Việt</button><span class="me">DP</span></div></header>${page}</div></div>`;
 document.querySelectorAll('i[data-i]').forEach(e=>e.outerHTML=svg(e.dataset.i));
 const set=d=>{document.body.classList.toggle('dark',d);document.getElementById('theme').innerHTML=svg(d?'moon':'sun');try{localStorage.setItem('dx-theme',d?'dark':'light')}catch(e){}};
 let d=false;try{d=localStorage.getItem('dx-theme')==='dark'}catch(e){}
 set(d);document.getElementById('theme').onclick=()=>set(!document.body.classList.contains('dark'));
 // tab / nút chuyển: nhóm .pills hoặc [data-tabs] đổi trạng thái chọn; panel theo data-for
 document.querySelectorAll('[data-tabs]').forEach(g=>g.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;g.querySelectorAll('button').forEach(x=>x.classList.toggle('on',x===b));const f=g.dataset.tabs;if(f&&b.dataset.k)document.querySelectorAll('[data-'+f+']').forEach(p=>p.classList.toggle('hide',p.dataset[f]!==b.dataset.k))}));
 document.querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>document.getElementById(b.dataset.open).classList.remove('hide'));
 document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>document.getElementById(b.dataset.close).classList.add('hide'));
 document.querySelectorAll('[data-menu]').forEach(b=>b.onclick=e=>{e.stopPropagation();const m=document.getElementById(b.dataset.menu);m.classList.toggle('hide')});
 document.addEventListener('click',()=>document.querySelectorAll('.menu').forEach(m=>m.classList.add('hide')));
 if(document.body.dataset.init) window[document.body.dataset.init]();
}
document.addEventListener('DOMContentLoaded',()=>{document.body.classList.add('dx');shell()});
// 08: số tiền > 5.000.000 thì thẻ Giám đốc duyệt sáng lên, ngược lại mờ.
function f08(){const a=document.getElementById('amt'),g=document.getElementById('gd').firstElementChild,d=g.querySelector('.dot');
 const up=()=>{const n=Number(a.value.replace(/\D/g,''));const on=n>5000000;g.style.opacity=on?1:.45;d.style.background=on?'#10B981':'#6EE7B7'};a.addEventListener('input',up);up()}
