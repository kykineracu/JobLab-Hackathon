import { useRef, useState } from 'react'
import '@fontsource-variable/unbounded'
import { ArrowRight, BookOpen, Briefcase, ChevronDown, ClipboardCheck, LayoutGrid, Menu, UserRound } from 'lucide-react'
import { Accordion, ToggleGroup } from 'radix-ui'
import { Button } from './components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from './components/ui/tabs'
import { Textarea } from './components/ui/textarea'
import { cases } from './catalog'
import { caseLink, catalogLink, companyWorksLink } from './urls'
import { useLandingMotion } from './use-landing-motion'
import './landing.css'

const base = import.meta.env.BASE_URL
const catalog = base + catalogLink
const hostedCaseSlugs = {
  'mobile-funnel': 'mobile-checkout-funnel',
  'delivery-price': 'delivery-fee-js',
  'delivery-screen': 'orbis-auto-editing',
} as const
type LandingCaseSlug = keyof typeof hostedCaseSlugs

const caseSlug = (slug: LandingCaseSlug, canSignIn: boolean) => canSignIn ? hostedCaseSlugs[slug] : slug
const fullCase = (slug: LandingCaseSlug, canSignIn: boolean) => base + caseLink(caseSlug(slug, canSignIn))
const examples = {
  marketing: {
    slug: 'mobile-funnel',
    title: 'Где теряются покупатели?',
    task: 'Какую гипотезу проверишь первой и по какой метрике оценишь результат?',
    answer: 'Проверю, бросают ли покупатели корзину из-за неожиданной стоимости доставки. Покажу её раньше половине посетителей и сравню долю оплат от числа добавлений в корзину.',
    strength: 'Есть конкретная гипотеза, контрольная группа и метрика, связанная с оплатой.',
    improvement: 'Укажи, сколько будет идти тест и как заметишь, если изменение снизит среднюю сумму заказа.',
  },
  code: {
    slug: 'delivery-price',
    title: 'Сколько стоит доставка?',
    task: 'Напиши функцию расчёта доставки. От 5 000 ₸ она бесплатная, для остальных заказов — 800 ₸. Покажи результат для заказов на 4 999 ₸ и 5 000 ₸.',
    answer: 'function deliveryFee(total) {\n  return total >= 5000 ? 0 : 800;\n}\n\ndeliveryFee(4999); // 800\ndeliveryFee(5000); // 0',
    strength: 'Пример проверяет обе стороны границы бесплатной доставки.',
    improvement: 'Определи, что функция должна вернуть для пустой корзины или отрицательной суммы.',
  },
} as const
type Track = keyof typeof examples
type DeviceScreen = 'catalog' | 'case' | 'review'
function getPracticeCases(canSignIn: boolean) {
  const slugs = Object.keys(hostedCaseSlugs) as LandingCaseSlug[]
  return slugs.flatMap((artwork) =>
    cases.filter((item) => item.slug === caseSlug(artwork, canSignIn)).map((item) => ({ item, artwork })),
  )
}

type PracticeCases = ReturnType<typeof getPracticeCases>

const nav = [['#portfolio', 'Пример работы'], ['#cases', 'Кейсы'], ['#mobile', 'Приложение']]
const trustedCompanies = [
  ['Orbis', 'orbis'],
  ['Keramin', 'keramin'],
  ['Geeks Pro', 'geeks-pro'],
  ['103', '103'],
  ['FINCA Bank', 'finca'],
  ['Top Market', 'top-market'],
] as const
function LandingCases({ practiceCases }: { practiceCases: PracticeCases }) {
  return <section className="lp-section" id="cases" aria-labelledby="lp-cases-heading">
    <div className="lp-section-heading">
      <h2 id="lp-cases-heading">Кейсы для практики</h2>
    </div>
    <div className="lp-case-grid">
      {practiceCases.map(({ item, artwork }) => <a href={base + caseLink(item.slug)} key={item.id}>
        <div className="lp-case-cover">
          <div className="lp-case-art" data-case={artwork} aria-hidden="true" />
          {artwork === 'delivery-screen' && <img className="lp-case-object" src={base + 'images/landing-wireframe-3d.webp'}
            width={256} height={256} alt="" loading="lazy" decoding="async" />}
          <span className="lp-case-badge">{item.role}</span>
        </div>
        <div className="lp-case-copy">
          <h3>{item.title}</h3>
          <div className="lp-case-meta"><span>{item.companyName} · {item.durationMinutes} мин</span><ArrowRight size={18} aria-hidden="true" /></div>
        </div>
      </a>)}
    </div>
    <div className="lp-cases-all"><Button asChild variant="outline"><a href={catalog}>Все кейсы <ArrowRight size={16} aria-hidden="true" /></a></Button></div>
  </section>
}

function Logo() {
  return <a className="lp-brand" href="#top"><img src={base + 'images/joblab-icon-light.svg'} alt="" width={32} height={32} />JobLab</a>
}

function TrustedCompanies() {
  return <section className="lp-trust lp-container" aria-labelledby="trusted-companies">
    <h2 id="trusted-companies">Нам доверяют</h2>
    <div className="lp-trust-scroll" role="group" aria-label="Логотипы компаний" tabIndex={0}>
      <div className="lp-trust-track">
        {[false, true].map((duplicate) => <ul key={String(duplicate)} className="lp-trust-logos"
          aria-hidden={duplicate || undefined} data-duplicate={duplicate || undefined}>
          {trustedCompanies.map(([name, file]) => <li key={file}>
            <img src={base + 'images/partners/' + file + '.webp'} alt={duplicate ? '' : name} loading="lazy" decoding="async" />
            <span aria-hidden="true">{name}</span>
          </li>)}
        </ul>)}
      </div>
    </div>
  </section>
}

function Funnel() {
  return <div className="lp-funnel">
    <div><span>Добавили в корзину</span><strong>1 000</strong></div>
    <div><span>Оплатили заказ</span><strong>240</strong></div>
    <span className="lp-meter" aria-hidden="true"><i /></span>
  </div>
}

function Review({ track }: { track: Track }) {
  const example = examples[track]
  return <div className="lp-review">
    <h3>Пример разбора подготовленного ответа</h3>
    <p><strong>Что получилось</strong>{example.strength}</p>
    <p><strong>Что улучшить</strong>{example.improvement}</p>
  </div>
}

function Device({ screen, practiceCases }: { screen: DeviceScreen, practiceCases: PracticeCases }) {
  return <div className="lp-phone">
    <img className="lp-phone-frame" src={base + 'images/landing-phone-frame.jpg'} width={736} height={1450} alt="" />
    <div className="lp-phone-screen">
      <div className="lp-phone-top"><span>JobLab</span><Briefcase size={16} /></div>
      <div className="lp-phone-body" key={screen}>
        {screen === 'catalog' ? <>
          <h3>Каталог кейсов</h3>
          {practiceCases.slice(0, 2).map(({ item }) => <article key={item.id}><small>{item.role}</small><strong>{item.title}</strong><span>{item.durationMinutes} мин</span></article>)}
        </> : screen === 'case' ? <>
          <span className="lp-phone-tag">Учебный кейс</span>
          <h3>Где теряются покупатели?</h3>
          <Funnel />
          <div className="lp-phone-answer"><strong>Твоё решение</strong><span>Какую гипотезу ты проверишь первой?</span></div>
        </> : <Review track="marketing" />}
      </div>
      <div className="lp-phone-nav" aria-hidden="true">
        <span className={screen === 'catalog' ? 'lp-phone-nav-active' : ''}><LayoutGrid size={17} />Кейсы</span>
        <span className={screen !== 'catalog' ? 'lp-phone-nav-active' : ''}><BookOpen size={17} />Практика</span>
        <span><UserRound size={17} />Профиль</span>
      </div>
    </div>
  </div>
}

function Demo({ canSignIn }: { canSignIn: boolean }) {
  const [track, setTrack] = useState<Track>('marketing')
  const [drafts, setDrafts] = useState<Record<Track, string>>({ marketing: '', code: '' })
  const [panel, setPanel] = useState('materials')
  const answerTab = useRef<HTMLButtonElement>(null)
  const reviewTab = useRef<HTMLButtonElement>(null)
  const example = examples[track]
  function selectTrack(next: Track) {
    setTrack(next)
    setPanel('materials')
  }
  function updateDraft(value: string) {
    setDrafts((current) => ({ ...current, [track]: value }))
  }
  return <section className="lp-demo" id="demo" aria-labelledby="demo-title">
      <div className="lp-demo-bar">
        <h2 id="demo-title" tabIndex={-1}><BookOpen size={17} aria-hidden="true" /> Учебный мини-кейс</h2>
        <ToggleGroup.Root type="single" value={track} onValueChange={(value) => {
          if (value === 'marketing' || value === 'code') selectTrack(value)
        }} aria-label="Направление мини-кейса" className="lp-track">
          <ToggleGroup.Item value="marketing">Маркетинг</ToggleGroup.Item>
          <ToggleGroup.Item value="code">JavaScript</ToggleGroup.Item>
        </ToggleGroup.Root>
      </div>
      <Tabs className="lp-editor" value={panel} onValueChange={setPanel}>
          <TabsList aria-label="Рабочая область мини-кейса">
            <TabsTrigger value="materials">Материалы</TabsTrigger>
            <TabsTrigger value="answer" ref={answerTab}>Ответ</TabsTrigger>
            <TabsTrigger value="review" ref={reviewTab}>Разбор</TabsTrigger>
          </TabsList>
          <TabsContent className="lp-material" value="materials">
            <div className="lp-material-title">
              <h3>{example.title}</h3>
              <img key={track} data-track={track} src={base + (track === 'marketing' ? 'images/landing-funnel-3d.webp' : 'images/landing-code-3d.webp')}
                width={192} height={192} alt="" decoding="async" />
            </div>
            {track === 'marketing' && <Funnel />}
            <p>{example.task}</p>
            <Button type="button" onClick={() => { setPanel('answer'); answerTab.current?.focus() }}>Написать ответ <ArrowRight size={16} aria-hidden="true" /></Button>
          </TabsContent>
          <TabsContent value="answer">
            <label htmlFor="lp-answer">Твоё решение</label>
            <Textarea id="lp-answer" className={track === 'code' ? 'lp-code' : ''} value={drafts[track]} onChange={(event) => updateDraft(event.target.value)} placeholder={track === 'code' ? 'function deliveryFee(total) { … }' : 'Я бы проверил…'} spellCheck={track !== 'code'} />
            <div className="lp-actions">
              <Button type="button" variant="outline" onClick={() => updateDraft(example.answer)}>Подставить пример</Button>
              <Button type="button" onClick={() => { setPanel('review'); reviewTab.current?.focus() }}>Пример разбора</Button>
            </div>
          </TabsContent>
          <TabsContent value="review"><Review track={track} /><p>Персональный разбор доступен в полном кейсе, если он включён.</p>
            <Button asChild><a href={fullCase(example.slug, canSignIn)}>Открыть полный кейс <ArrowRight size={16} /></a></Button>
          </TabsContent>
      </Tabs>
  </section>
}

const mobileViews = [
  { screen: 'catalog', title: 'Каталог', summary: 'Выбери задачу по роли и времени, которое есть на практику.', icon: LayoutGrid },
  { screen: 'case', title: 'Задание', summary: 'Открой материалы и вернись к сохранённому черновику с телефона.', icon: BookOpen },
  { screen: 'review', title: 'Разбор', summary: 'Посмотри сильные стороны решения и рекомендации по улучшению.', icon: ClipboardCheck },
] as const

function MobilePreview({ apk, practiceCases }: { apk?: string, practiceCases: PracticeCases }) {
  const [screen, setScreen] = useState<DeviceScreen>('catalog')

  return <section className="lp-section lp-mobile" id="mobile" aria-labelledby="lp-mobile-title">
    <div className="lp-section-heading">
      <h2 id="lp-mobile-title">JobLab на телефоне</h2>
      <p>Выбери, какой экран посмотреть.</p>
      <Accordion.Root type="single" value={screen} onValueChange={(value) => {
        if (value === 'catalog' || value === 'case' || value === 'review') setScreen(value)
      }} className="lp-mobile-views">
        {mobileViews.map(({ screen: value, title, summary, icon: Icon }) => <Accordion.Item key={value} value={value}>
          <Accordion.Header asChild><h3>
            <Accordion.Trigger>
              <Icon size={18} aria-hidden="true" /><span>{title}</span><ChevronDown size={16} aria-hidden="true" />
            </Accordion.Trigger>
          </h3></Accordion.Header>
          <Accordion.Content><p>{summary}</p></Accordion.Content>
        </Accordion.Item>)}
      </Accordion.Root>
      <div className="lp-mobile-actions">
        <Button asChild><a href={catalog}>Открыть веб-версию <ArrowRight size={17} aria-hidden="true" /></a></Button>
        {apk
          ? <a className="lp-text-link" href={apk}>Скачать для Android</a>
          : <p>Приложение для Android в разработке</p>}
      </div>
    </div>
    <figure className="lp-device-preview" aria-label="Превью мобильного интерфейса">
      <img className="lp-device-accent lp-device-folder" src={base + 'images/landing-folder-3d.webp'} width={224} height={224} alt="" loading="lazy" decoding="async" />
      <div className="lp-device-layer"><Device screen={screen} practiceCases={practiceCases} /></div>
      <img className="lp-device-accent lp-device-check" src={base + 'images/landing-check-3d.webp'} width={224} height={224} alt="" loading="lazy" decoding="async" />
    </figure>
  </section>
}

export function LandingPage({ canSignIn }: { canSignIn: boolean }) {
  const root = useRef<HTMLDivElement>(null)
  useLandingMotion(root)
  const login = canSignIn ? base + '?login=1' + catalogLink : catalog
  const employer = base + (canSignIn ? '?login=1' : '') + companyWorksLink
  const apk = import.meta.env.VITE_ANDROID_APK_URL?.trim()
  const practiceCases = getPracticeCases(canSignIn)
  const faq = [
    ['Как проходит работа с кейсом?', 'Выбери задачу, изучи материалы и напиши решение. Для кейсов с разбором после отправки можно посмотреть обратную связь и добавить работу в портфолио.'],
    ['Нужен ли аккаунт?', 'Демо и каталог доступны без входа. Аккаунт нужен для сохранения и отправки решения.'],
    ['Чем учебный кейс отличается от кейса компании?', 'Учебные задания подписаны «Учебный кейс». У заданий от компаний в карточке указан источник.'],
  ]
  return <div className="lp" id="top" ref={root}>
    <a href="#content" className="lp-skip">К содержанию</a>
    <header className="lp-header">
      <div className="lp-header-inner lp-container">
        <Logo />
        <nav className="lp-nav" aria-label="Разделы лендинга">{nav.map(([href, label]) => <a key={href} href={href}>{label}</a>)}</nav>
        <a className="lp-login" href={login}>{canSignIn ? 'Войти' : 'Веб-версия'} <ArrowRight size={16} aria-hidden="true" /></a>
        <details className="lp-menu" onKeyDown={(event) => {
          if (event.key !== 'Escape' || !event.currentTarget.open) return
          event.currentTarget.open = false
          event.currentTarget.querySelector('summary')?.focus()
        }}>
          <summary aria-label="Меню лендинга"><Menu size={22} aria-hidden="true" /></summary>
          <nav aria-label="Разделы лендинга">{nav.map(([href, label]) => <a key={href} href={href} onClick={(event) => { event.currentTarget.closest('details')!.open = false }}>{label}</a>)}</nav>
        </details>
      </div>
    </header>
    <main id="content">
      <section className="lp-hero" aria-labelledby="lp-title">
        <div className="lp-hero-inner lp-container">
          <div className="lp-hero-copy">
            <h1 id="lp-title">Первые кейсы для портфолио</h1>
            <p>Выбери задачу по маркетингу, разработке или дизайну. Реши её и получи разбор.</p>
            <div className="lp-actions lp-hero-actions">
              <Button asChild><a href="#demo" onClick={() => document.getElementById('demo-title')?.focus({ preventScroll: true })}>Попробовать кейс</a></Button>
              <a className="lp-text-link" href="#cases">Смотреть кейсы <ArrowRight size={16} aria-hidden="true" /></a>
            </div>
          </div>
          <Demo canSignIn={canSignIn} />
        </div>
      </section>
      <TrustedCompanies />
      <section className="lp-work" id="portfolio" aria-labelledby="lp-portfolio-title">
        <div className="lp-section">
          <div className="lp-section-heading"><h2 id="lp-portfolio-title">От кейса до портфолио</h2></div>
          <div className="lp-work-card">
            <div className="lp-work-visual">
              <img src={base + 'images/landing-delivery-3d.webp'} alt="" width={560} height={560} loading="lazy" decoding="async" />
            </div>
            <div className="lp-portfolio">
              <span className="lp-label">JavaScript · пример учебной работы</span>
              <h3>Расчёт стоимости доставки</h3>
              <Tabs defaultValue="solution">
                <TabsList aria-label="Пример работы в портфолио">
                  <TabsTrigger value="context">Задание</TabsTrigger>
                  <TabsTrigger value="solution">Решение</TabsTrigger>
                  <TabsTrigger value="feedback">Разбор</TabsTrigger>
                </TabsList>
                <TabsContent value="context"><p>{examples.code.task}</p></TabsContent>
                <TabsContent value="solution"><pre><code>{examples.code.answer}</code></pre></TabsContent>
                <TabsContent value="feedback"><p>{examples.code.strength} {examples.code.improvement}</p></TabsContent>
              </Tabs>
              <a className="lp-text-link" href={fullCase('delivery-price', canSignIn)}>Открыть полный кейс <ArrowRight size={16} aria-hidden="true" /></a>
            </div>
          </div>
        </div>
      </section>
      <LandingCases practiceCases={practiceCases} />
      <MobilePreview apk={apk} practiceCases={practiceCases} />
      <section className="lp-section lp-split lp-faq-section" id="faq">
        <div className="lp-section-heading"><h2>Частые вопросы</h2></div>
        <Accordion.Root type="single" collapsible className="lp-faq">
          {faq.map(([question, answer], index) => <Accordion.Item key={question} value={String(index)}>
            <Accordion.Header asChild><h3><Accordion.Trigger>{question}<ChevronDown size={18} aria-hidden="true" /></Accordion.Trigger></h3></Accordion.Header>
            <Accordion.Content><p>{answer}</p></Accordion.Content>
          </Accordion.Item>)}
        </Accordion.Root>
      </section>
    </main>
    <footer className="lp-footer lp-container"><Logo /><nav aria-label="Ссылки в подвале"><a href={catalog}>Каталог</a><a href="#mobile">Приложение</a><a href="#faq">Вопросы</a><a href={employer}>Работодателям</a></nav></footer>
  </div>
}
