// A方式 display. Uses published state only; never reconstructs a future board.
export function LegacySpectator({H,ids=[],names={},live={},ko={},result,probA,startAt,time,scoreA,feed=[],onLeave,children}){
 const[focus,setFocus]=React.useState(ids[0]),[expanded,setExpanded]=React.useState(false),selected=ids.includes(focus)?focus:ids[0];
 const number=x=>typeof x==='number'&&Number.isFinite(x)?x:null,text=x=>number(x)===null?'未記録':Math.round(x);
 const hud=u=>({score:scoreA?.sc?.[u],correct:scoreA?.log?.filter(x=>x.w===u).length,combo:scoreA?.cb?.[u]});
 const notice=feed.at(-1)?.txt;
 return ReactDOM.createPortal(<main className={'next-spectator '+(expanded?'expanded':'')} data-next-legacy-spectator="A"><header><h1>観戦・A方式</h1><button onClick={onLeave}>観戦を終了</button></header>
 <div className="next-spectator-hud">{ids.map(u=>{const s=hud(u);return <button key={u} aria-pressed={u===selected} onClick={()=>setFocus(u)}><strong>{names[u]||'プレイヤー'}</strong><span>{text(s.score)}点</span><small>正解{text(s.correct)}問 ／ {text(s.combo)}コンボ{ko[u]?' ／ KO':''}</small></button>})}</div>
 {notice&&<p aria-live="polite">{notice}</p>}<button className="next-view-size" onClick={()=>setExpanded(v=>!v)}>{expanded?'全員を並べる':'選択した盤面を拡大'}</button>
 <div className="next-spectator-boards">{ids.map(u=>{const l=live[u]||{},ready=!result&&time>=startAt&&!ko[u]&&time>=(l.freezeUntil||0)&&l.resolving!==true&&!!probA,p=ready?probA:null;
 return <section key={u} data-spectator-player={u} className={'spectator-board '+(u===selected?'focused':'')}><h2>{names[u]||'プレイヤー'}</h2>{p?<div className="next-readonly-board" inert=""><H.TargetCard v7 poly={p.poly} level={p.level||l.lv} qLabel="共有された問題"/><H.BattleBoard v7 tiles={p.tiles} disabled onMatch={()=>{}}/></div>:<p role="status">{result?'試合終了':time<startAt?'開始待ち':time<(l.freezeUntil||0)?'FREEZE中':ko[u]?'KO':'次の問題または盤面の共有を待っています'}</p>}</section>})}</div>
 {result&&<p>{result.draw?'引き分け':result.winner?`${names[result.winner]||'プレイヤー'}の勝利`:'結果を確定しました'}</p>}<section className="next-spectator-support" aria-label="観戦者の応援">{children}</section>
 </main>,document.body);
}
