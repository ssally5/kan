import React from 'react';

// Original Kan icons and CSS intentionally preserved.
export function Icon({name,paths}) {
  return <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"
    dangerouslySetInnerHTML={{__html:paths[name] || paths.book}}/>;
}
export function Button({action, className='', children}) {
  return <button className={className} data-action={action}>{children}</button>;
}

// The dictionary home page is native React. The controller owns the
// debounced requests and updates the results island without remounting input.
export function SearchPage({query,mode,results,paths,authenticated,due,saved,completed,traditional}) {
  return <>
    <div className="heading"><h1>Search</h1></div>
    <div className="searchbox">
      <Icon name="search" paths={paths}/>
      <input id="search" aria-label="Search dictionary" placeholder="Search Chinese, pinyin, or English…" defaultValue={query} autoComplete="off"/>
      <select id="mode" aria-label="Search type" defaultValue={mode}>
        {['Auto','English','Pinyin'].map(x=><option key={x}>{x}</option>)}
      </select>
    </div>
    <div className="hint">Examples: {(traditional?['學習','peng you','discover','今天我們一起去學校']:['学习','peng you','discover','今天我们一起去学校']).map(q=><button key={q} data-query={q}>{q}</button>)}</div>
    <div className="columns">
      <section>
        <div className="sectiontitle"><h2 id="results-title">{query?'Search results':'Dictionary'}</h2></div>
        <div id="results" dangerouslySetInnerHTML={{__html:results || (query ? '<div class="card empty">Searching…</div>':'<div class="card empty">Enter Chinese, pinyin, or English to search the dictionary.</div>')}}/>
      </section>
      <aside className="aside">
        <div className="card study">
          <h2>Spaced Review</h2>
          {authenticated ? <>
            <div className="study-count">{due}<small>words ready to review</small></div>
            <Button action="start-review" className="primary">Start review <Icon name="arrow" paths={paths}/></Button>
            <div className="stats"><div><strong>{saved}</strong><small>saved words</small></div><div><strong>{completed}</strong><small>completed</small></div></div>
          </> : <Button action="auth-login" className="primary">Sign in <Icon name="arrow" paths={paths}/></Button>}
        </div>
        <div className="card quick">
          {[['quiz','Quiz'],['scan','Scan']].map(([p,label])=><button key={p} data-nav={p}><span className="badgeicon"><Icon name={p} paths={paths}/></span><span><strong>{label}</strong></span><span>↗</span></button>)}
        </div>
      </aside>
    </div>
  </>;
}

// Incremental React migration: preserve complex, already-working study screens
// as isolated template views rather than rewriting their state machine at once.
export function LegacyPage({html}) {
  return <div style={{display:'contents'}} dangerouslySetInnerHTML={{__html:html}}/>;
}
export function AppShell({page,navs,paths,authenticated,username,traditional,due,children}) {
  const account = username || 'Guest';
  return <>
    <aside className="sidebar">
      <Button action="menu" className="sidebar-close ghost">✕</Button>
      <div className="brand"><span className="seal">看</span><div>kan</div></div>
      <nav className="nav">
        {navs.map(([p,n])=><button key={p} data-nav={p} className={page===p?'active':''}>
          <Icon name={p} paths={paths}/>{n}{p==='review'&&authenticated&&<span className="count">{due}</span>}
        </button>)}
      </nav>
      <div className="sidebar-bottom">
        <nav className="nav"><button data-nav="settings" className={page==='settings'?'active':''}><Icon name="settings" paths={paths}/>Settings &amp; Account</button></nav>
        <div className="account"><span className="avatar">人</span><div>{account}<small>{username?'Signed in':'Not signed in'}</small></div></div>
      </div>
    </aside>
    <main className="main">
      <header className="topbar">
        <div><Button action="menu" className="mobile-menu ghost"><Icon name="menu" paths={paths}/></Button><span className="breadcrumb">{navs.find(n=>n[0]===page)?.[1]||'Settings & Account'}</span></div>
        <div className="topright"><span className="tag">KAN</span><span className="muted">{traditional?'繁體中文':'简体中文'}</span>
          <Button action={username?'account':'auth-login'} className="small ghost">{username||'Sign in'}</Button>
        </div>
      </header>
      <div id="content">{children}</div>
      <footer className="footer"><span>Dictionary search · {username?'Account connected':'No guest data is stored'}</span></footer>
    </main>
  </>;
}
