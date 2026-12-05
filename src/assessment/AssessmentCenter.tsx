import { useEffect, useMemo, useRef, useState } from 'react'
import { Activity, CheckCircle2, ChevronRight, Clock3, Eye, FileQuestion, RotateCcw, Stethoscope } from 'lucide-react'
import { useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { publicAssetUrl } from '../lib/publicAssetUrl'
import { useAuth } from '../auth/AuthContext'
import { useLang, useTr } from '../i18n'
import { anatomateLectures, anatomateYears } from '../data/anatomate'
import { ModuleAccessGate, ModuleProductSummary, type ModuleProductType } from '../payments/ModuleAccess'
import { useStudentYear } from '../hooks/useStudentYear'
import { useAdmin } from '../hooks/useAdmin'

type AssessmentType = 'case' | 'osce' | 'ospe' | 'spotter'

function caseLevelName(level: number, ar: boolean) {
  const en = ['','Identify','Explain','Apply','Integrate / Clinical']
  const arLabels = ['','تحديد','تفسير','تطبيق','تكامل / سريري']
  return (ar ? arLabels[level] : en[level]) || String(level)
}
type ChoiceQuestion = {
  prompt: string
  options: string[]
}

type AssessmentResult = {
  score: number
  max_score: number
  question_results: { index: number; is_correct: boolean; correct_answer: number | null; explanation: string }[]
  key_points: string[]
  checklist_mode?: string | null
}
type ChecklistItem = { label: string; marks: number }
type AssessmentContent = {
  questions?: ChoiceQuestion[]
  checklist?: ChecklistItem[]
  key_points?: string[]
}
type AssessmentItem = {
  id: string
  assessment_type: AssessmentType
  year: number
  module_code: string
  lecture_id: string | null
  title: string
  stem: string
  instructions: string | null
  media_url: string | null
  media_alt: string | null
  difficulty: number
  time_limit_seconds: number | null
  content: AssessmentContent
}


function ProtectedAssessmentImage({ itemId, mediaPath, alt }: { itemId: string; mediaPath: string; alt: string }) {
  const [url, setUrl] = useState('')
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let active = true
    setFailed(false)

    if (!mediaPath.startsWith('private:')) {
      setUrl(publicAssetUrl(mediaPath) || '')
      return () => { active = false }
    }

    if (!supabase) {
      setFailed(true)
      setUrl('')
      return () => { active = false }
    }

    supabase.functions.invoke('assessment-media-access', { body: { itemId } })
      .then(({ data, error }) => {
        if (!active) return
        if (error || data?.error || !data?.url) {
          setFailed(true)
          setUrl('')
          return
        }
        setUrl(String(data.url))
      })

    return () => { active = false }
  }, [itemId, mediaPath])

  if (failed) return <div className="assessmentempty">Protected image could not be loaded.</div>
  if (!url) return <div className="assessmentempty">Loading protected image…</div>
  return <img src={url} alt={alt} loading="lazy" />
}

function useAssessmentItems(types?: AssessmentType[]) {
  const [items, setItems] = useState<AssessmentItem[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [loadStatus, setLoadStatus] = useState<number | null>(null)
  const [retryToken, setRetryToken] = useState(0)
  const typeKey = types?.join('|') || ''

  useEffect(() => {
    let cancelled = false
    const loadAll = async () => {
      if (!supabase) {
        if (!cancelled) {
          setItems([])
          setLoadError('The learning database is not configured.')
          setLoading(false)
        }
        return
      }

      setLoading(true)
      setLoadError('')
      setLoadStatus(null)
      const pageSize = 500
      const all: AssessmentItem[] = []
      for (let from = 0; ; from += pageSize) {
        let query = supabase
          .from('assessment_items')
          .select('id, assessment_type, year, module_code, lecture_id, title, stem, instructions, media_url, media_alt, difficulty, time_limit_seconds')
          .eq('published', true)
          .eq('quality_status', 'ready')
          .order('year')
          .order('module_code')
          .order('created_at')
          .order('id')
          .range(from, from + pageSize - 1)
        if (typeKey) query = query.in('assessment_type', typeKey.split('|') as AssessmentType[])

        const { data, error, status } = await query
        if (cancelled) return
        if (error) {
          setItems([])
          setLoadStatus(status)
          setLoadError(error.message || 'The assessment bank could not be loaded.')
          setLoading(false)
          return
        }
        const page = (data || []) as AssessmentItem[]
        all.push(...page)
        if (page.length < pageSize) break
      }
      if (!cancelled) {
        setItems(all)
        setLoading(false)
      }
    }
    void loadAll().catch((err: unknown) => {
      if (!cancelled) {
        setItems([])
        setLoadError(err instanceof Error ? err.message : 'The assessment bank could not be loaded.')
        setLoading(false)
      }
    })
    return () => { cancelled = true }
  }, [typeKey, retryToken])

  return { items, loading, loadError, loadStatus, retry: () => setRetryToken((value) => value + 1) }
}

function AssessmentLoadError({ message, status, retry }: { message: string; status: number | null; retry: () => void }) {
  const tr = useTr()
  return (
    <div className="assessmentempty">
      <p role="alert">{status === 402
        ? tr('The learning service is temporarily unavailable. This does not mean your subscription has expired. Please retry later.', 'خدمة التعلم غير متاحة مؤقتًا. هذا لا يعني انتهاء اشتراكك. حاول مرة أخرى لاحقًا.')
        : tr('Could not load assessments. Check your connection and retry.', 'تعذر تحميل التقييمات. راجع اتصالك بالإنترنت وحاول مجددًا.')}</p>
      {status !== 402 && <small>{message}</small>}
      <div><button type="button" className="secondary" onClick={retry}><RotateCcw size={16}/>{tr('Retry', 'إعادة المحاولة')}</button></div>
    </div>
  )
}

function AssessmentListPage({ types, titleEn, titleAr, bodyEn, bodyAr, productType }: {
  types: AssessmentType[]
  titleEn: string
  titleAr: string
  bodyEn: string
  bodyAr: string
  productType?: ModuleProductType
}) {
  const nav = useNavigate()
  const tr = useTr()
  const { user } = useAuth()
  const { isAdmin } = useAdmin(user?.id)
  const { year: studentYear } = useStudentYear()
  const { items, loading, loadError, loadStatus, retry } = useAssessmentItems(types)
  const [openYears, setOpenYears] = useState<Set<number>>(new Set())
  const [openModules, setOpenModules] = useState<Set<string>>(new Set())

  const visibleItems = items.filter((row) => isAdmin || !studentYear || row.year === studentYear)
  const visibleYears = isAdmin
    ? anatomateYears
    : studentYear
      ? anatomateYears.filter((year) => year.year === studentYear)
      : anatomateYears

  const renderCards = (moduleItems: AssessmentItem[]) => (
    <div className="assessmentcards">
      {moduleItems.map((item) => (
        <button key={item.id} className="assessmentcard" onClick={() => nav('/assessments/item/' + item.id)}>
          <div className="assessmenticon">
            {item.assessment_type === 'case' ? <Activity /> : item.assessment_type === 'spotter' ? <Eye /> : <Stethoscope />}
          </div>
          <div className="grow">
            <small>{item.assessment_type.toUpperCase()} · {item.time_limit_seconds ? Math.ceil(item.time_limit_seconds / 60) + ' min' : tr('Untimed', 'بدون وقت')}</small>
            <h3>{item.title}</h3>
            <p>{item.stem}</p>
          </div>
          <ChevronRight />
        </button>
      ))}
    </div>
  )

  return (
    <div className="page assessmentpage">
      <div className="pagehead">
        <div>
          <span className="eyebrow">KIFARO ASSESSMENTS</span>
          <h1>{tr(titleEn, titleAr)}</h1>
          <p>{tr(bodyEn, bodyAr)}</p>
        </div>
      </div>

      {loading ? <div className="assessmentempty">{tr('Loading assessments…', 'جارٍ تحميل التقييمات…')}</div> : loadError ? <AssessmentLoadError message={loadError} status={loadStatus} retry={retry} /> : (visibleItems.length || Boolean(productType)) ? (
        <div className="assessmentyears">
          {visibleYears.map((year) => {
            const yearItems = visibleItems.filter((item) => item.year === year.year)
            if (!yearItems.length && !productType) return null
            const yearOpen = openYears.has(year.year)
            return (
              <section className={yearOpen ? 'assessmentyear open' : 'assessmentyear'} key={year.year}>
                <button
                  className="assessmentyearhead caseaccordionbutton"
                  type="button"
                  aria-expanded={yearOpen}
                  onClick={() => setOpenYears((current) => {
                    const next = new Set(current)
                    if (next.has(year.year)) next.delete(year.year)
                    else next.add(year.year)
                    return next
                  })}
                >
                  <div><span className="yearbadge">YEAR {year.year}</span><h2>{tr('Medical Year ' + year.year, 'السنة الطبية ' + year.year)}</h2></div>
                  <div className="caseaccordionmeta">
                    <span className="mcqcount">{yearItems.length}</span>
                    <ChevronRight className="caseaccordionchevron" size={22}/>
                  </div>
                </button>

                {yearOpen && (
                  <div className="assessmentmodules">
                    {year.modules.map((module) => {
                      const moduleItems = yearItems.filter((item) => item.module_code === module.code)
                      if (module.code === 'ORIENTATION') return null
                      if (!moduleItems.length && !productType) return null
                      const moduleKey = year.year + ':' + module.slug + ':' + titleEn
                      const moduleOpen = openModules.has(moduleKey)
                      return (
                        <div className={moduleOpen ? 'assessmentmodule open' : 'assessmentmodule'} key={module.slug}>
                          <button
                            className="assessmentmodulehead caseaccordionbutton"
                            type="button"
                            aria-expanded={moduleOpen}
                            onClick={() => setOpenModules((current) => {
                              const next = new Set(current)
                              if (next.has(moduleKey)) next.delete(moduleKey)
                              else next.add(moduleKey)
                              return next
                            })}
                          >
                            <div><small>{module.code}</small><h3>{module.title}</h3></div>
                            <div className="caseaccordionmeta">
                              <span className="mcqcount">{moduleItems.length}</span>
                              <ChevronRight className="caseaccordionchevron" size={20}/>
                            </div>
                          </button>

                          {moduleOpen && (
                            <div className="assessmentmodulecontent">
                              {productType
                                ? <ModuleAccessGate moduleCode={module.code} productType={productType}>{renderCards(moduleItems)}</ModuleAccessGate>
                                : renderCards(moduleItems)}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </section>
            )
          })}
        </div>
      ) : <div className="assessmentempty">{tr('No published assessments yet.', 'لا توجد تقييمات منشورة حتى الآن.')}</div>}
    </div>
  )
}

export function AssessmentCenterPage() {
  const nav = useNavigate()
  const tr = useTr()
  const cards = [
    { path: '/mcq', icon: <FileQuestion />, title: tr('MCQ Bank', 'بنك MCQ'), body: tr('Lecture-based questions with mastery tracking and weak-topic reports.', 'أسئلة حسب المحاضرة مع قياس المستوى وتحديد نقاط الضعف.') },
    { path: '/cases', icon: <Activity />, title: tr('Clinical Cases', 'الحالات السريرية'), body: tr('Apply anatomy to short clinical scenarios and localization.', 'طبّق التشريح على سيناريوهات سريرية قصيرة وتحديد موضع المشكلة.') },
    { path: '/osce', icon: <Stethoscope />, title: 'OSCE / OSPE', body: tr('Timed stations, practical checklists and structured self-assessment.', 'محطات بوقت وقوائم تقييم عملية وتقييم ذاتي منظم.') },
    { path: '/spotters', icon: <Eye />, title: tr('Image Spotters', 'السبوتر والصور'), body: tr('Practice structure identification with simplified schematic drawings; these are not specimen photographs.', 'تدرّب على تحديد التراكيب برسومات تخطيطية مبسطة، وليست صور عينات تشريحية حقيقية.') },
    { path: '/viva-bank', icon: <FileQuestion />, title: tr('Viva', 'الفايفا'), body: tr('Oral-style recall with structured criteria and hints.', 'أسئلة شفهية منظمة مع معايير تقييم وتلميحات.') },
  ]

  return (
    <div className="page assessmentpage">
      <div className="pagehead"><div><span className="eyebrow">KIFARO ASSESSMENT CENTER</span><h1>{tr('Assessment Center', 'مركز التقييم')}</h1><p>{tr('One place for knowledge, application, practical skills and image recognition.', 'مكان واحد لتقييم المعرفة والتطبيق والمهارات العملية والتعرف على الصور.')}</p></div></div>
      <div className="assessmenthubgrid">
        {cards.map((card) => <button key={card.path} className="assessmenthubcard" onClick={() => nav(card.path)}><div>{card.icon}</div><h2>{card.title}</h2><p>{card.body}</p><span>{tr('Open', 'فتح')} <ChevronRight size={16}/></span></button>)}
      </div>
    </div>
  )
}

export function CasesPage() {
  const nav = useNavigate()
  const tr = useTr()
  const lang = useLang()
  const { user } = useAuth()
  const { isAdmin } = useAdmin(user?.id)
  const { year: studentYear } = useStudentYear()
  const { items, loading, loadError, loadStatus, retry } = useAssessmentItems(['case'])
  const [openYears, setOpenYears] = useState<Set<number>>(new Set())
  const [openModules, setOpenModules] = useState<Set<string>>(new Set())
  const caseItems = items.filter((item) => item.assessment_type === 'case')
  const visibleYears = isAdmin
    ? anatomateYears
    : studentYear
      ? anatomateYears.filter((item) => item.year === studentYear)
      : anatomateYears

  return (
    <div className="page assessmentpage casespage">
      <div className="pagehead">
        <div>
          <span className="eyebrow">ANATOMATE CLINICAL CASES</span>
          <h1>{tr('Clinical Cases', 'الحالات السريرية')}</h1>
          <p>{tr(
            'Cases follow the curriculum so you can move from anatomy facts to clinical application lecture by lecture.',
            'الحالات ماشية بنفس ترتيب المنهج عشان تنتقل من المعلومة التشريحية للتطبيق السريري محاضرة بمحاضرة.'
          )}</p>
        </div>
        <div className="casesummary">
          <strong>{caseItems.length}</strong>
          <span>{tr('published cases', 'حالة منشورة')}</span>
        </div>
      </div>

      {loading ? (
        <div className="assessmentempty">{tr('Loading cases…', 'جارٍ تحميل الحالات…')}</div>
      ) : loadError ? (
        <AssessmentLoadError message={loadError} status={loadStatus} retry={retry} />
      ) : (
        <div className="caseyears">
          {visibleYears.map((year) => {
            const yearCases = caseItems.filter((item) => item.year === year.year)
            const yearOpen = openYears.has(year.year)
            return (
              <section className={yearOpen ? 'caseyear open' : 'caseyear'} key={year.year}>
                <button
                  className="caseyearhead caseaccordionbutton"
                  type="button"
                  aria-expanded={yearOpen}
                  onClick={() => setOpenYears((current) => {
                    const next = new Set(current)
                    if (next.has(year.year)) next.delete(year.year)
                    else next.add(year.year)
                    return next
                  })}
                >
                  <div>
                    <span className="yearbadge">YEAR {year.year}</span>
                    <h2>{tr('Medical Year ' + year.year, 'السنة الطبية ' + year.year)}</h2>
                  </div>
                  <div className="caseaccordionmeta">
                    <span className="mcqcount">{yearCases.length} {tr('cases', 'حالات')}</span>
                    <ChevronRight className="caseaccordionchevron" size={22}/>
                  </div>
                </button>

                {yearOpen && (
                  <div className="casemodules">
                    {year.modules.map((module) => {
                      const moduleCases = yearCases.filter((item) => item.module_code === module.code)
                      const moduleKey = year.year + ':' + module.slug
                      const moduleOpen = openModules.has(moduleKey)
                      return (
                        <div className={moduleOpen ? 'casemodule open' : 'casemodule'} key={module.slug}>
                          <button
                            className="casemodulehead caseaccordionbutton"
                            type="button"
                            aria-expanded={moduleOpen}
                            onClick={() => setOpenModules((current) => {
                              const next = new Set(current)
                              if (next.has(moduleKey)) next.delete(moduleKey)
                              else next.add(moduleKey)
                              return next
                            })}
                          >
                            <div><small>{module.code}</small><h3>{module.title}</h3></div>
                            <div className="casemodulemeta">
                              <ModuleProductSummary moduleCode={module.code} productType="cases" />
                              <span>{moduleCases.length} {tr('cases', 'حالات')}</span>
                              <ChevronRight className="caseaccordionchevron" size={20}/>
                            </div>
                          </button>

                          {moduleOpen && (
                            <div className="casemodulecontent">
                              <ModuleAccessGate moduleCode={module.code} productType="cases">
                                <div className="caselectures">
                                  {module.lectures.map((lecture) => {
                                    const lectureCases = moduleCases.filter((item) => item.lecture_id === lecture.id)
                                    return (
                                      <div className="caselecture" key={lecture.id}>
                                        <div className="caselecturehead">
                                          <div className="lectureseq">{lecture.sequence}</div>
                                          <div><small>{lecture.system}</small><h4>{lecture.title}</h4></div>
                                          <span>{lectureCases.length} {tr('cases', 'حالات')}</span>
                                        </div>

                                        {lectureCases.length ? (
                                          <div className="casecards">
                                            {lectureCases.map((item) => (
                                              <button key={item.id} className="casecard" onClick={() => nav('/assessments/item/' + item.id)}>
                                                <div className="casecardtop">
                                                  <span className={'difficulty d' + item.difficulty}>{tr('Level', 'مستوى')} {item.difficulty}</span>
                                                  {item.time_limit_seconds && <span><Clock3 size={14}/>{Math.ceil(item.time_limit_seconds/60)} min</span>}
                                                </div>
                                                <h5>{item.title}</h5>
                                                <p>{item.stem}</p>
                                                <strong>{tr('Open case', 'افتح الحالة')} <ChevronRight size={16}/></strong>
                                              </button>
                                            ))}
                                          </div>
                                        ) : (
                                          <div className="caseempty">{tr('Cases coming soon for this lecture.', 'سيتم إضافة حالات لهذه المحاضرة قريبًا.')}</div>
                                        )}
                                      </div>
                                    )
                                  })}
                                </div>
                              </ModuleAccessGate>
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </section>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function OSCEPage() {
  const nav = useNavigate()
  const tr = useTr()
  const { user } = useAuth()
  const { isAdmin } = useAdmin(user?.id)
  const { year: studentYear } = useStudentYear()
  const { items, loading, loadError, loadStatus, retry } = useAssessmentItems(['osce','ospe'])
  const [openYears, setOpenYears] = useState<Set<number>>(new Set())
  const [openModules, setOpenModules] = useState<Set<string>>(new Set())
  const visibleYears = isAdmin
    ? anatomateYears
    : studentYear
      ? anatomateYears.filter((item) => item.year === studentYear)
      : anatomateYears

  return (
    <div className="page assessmentpage">
      <div className="pagehead">
        <div>
          <span className="eyebrow">KIFARO PRACTICAL ASSESSMENT</span>
          <h1>{tr('OSCE / OSPE Stations', 'محطات OSCE / OSPE')}</h1>
          <p>{tr('Unlock practical stations once per module.', 'افتح المحطات العملية مرة واحدة لكل موديول.')}</p>
        </div>
      </div>

      {loading ? <div className="assessmentempty">{tr('Loading stations…', 'جارٍ تحميل المحطات…')}</div> : loadError ? <AssessmentLoadError message={loadError} status={loadStatus} retry={retry} /> : (
        <div className="assessmentyears">
          {visibleYears.map((year) => {
            const yearItems = items.filter((item) => item.year === year.year)
            const yearOpen = openYears.has(year.year)
            return (
              <section className={yearOpen ? 'assessmentyear open' : 'assessmentyear'} key={year.year}>
                <button
                  className="assessmentyearhead caseaccordionbutton"
                  type="button"
                  aria-expanded={yearOpen}
                  onClick={() => setOpenYears((current) => {
                    const next = new Set(current)
                    if (next.has(year.year)) next.delete(year.year)
                    else next.add(year.year)
                    return next
                  })}
                >
                  <div><span className="yearbadge">YEAR {year.year}</span><h2>{tr('Medical Year ' + year.year, 'السنة الطبية ' + year.year)}</h2></div>
                  <div className="caseaccordionmeta">
                    <span className="mcqcount">{yearItems.length}</span>
                    <ChevronRight className="caseaccordionchevron" size={22}/>
                  </div>
                </button>

                {yearOpen && (
                  <div className="assessmentmodules">
                    {year.modules.map((module) => {
                      const moduleItems = yearItems.filter((item) => item.module_code === module.code)
                      if (module.code === 'ORIENTATION') return null
                      const moduleKey = year.year + ':' + module.slug + ':osce'
                      const moduleOpen = openModules.has(moduleKey)
                      return (
                        <div className={moduleOpen ? 'assessmentmodule open' : 'assessmentmodule'} key={module.slug}>
                          <button
                            className="assessmentmodulehead caseaccordionbutton"
                            type="button"
                            aria-expanded={moduleOpen}
                            onClick={() => setOpenModules((current) => {
                              const next = new Set(current)
                              if (next.has(moduleKey)) next.delete(moduleKey)
                              else next.add(moduleKey)
                              return next
                            })}
                          >
                            <div><small>{module.code}</small><h3>{module.title}</h3></div>
                            <div className="caseaccordionmeta">
                              <span className="mcqcount">{moduleItems.length}</span>
                              <ChevronRight className="caseaccordionchevron" size={20}/>
                            </div>
                          </button>

                          {moduleOpen && (
                            <div className="assessmentmodulecontent">
                              <ModuleAccessGate moduleCode={module.code} productType="osce">
                                <div className="assessmentcards">
                                  {moduleItems.map((item) => (
                                    <button key={item.id} className="assessmentcard" onClick={() => nav('/assessments/item/' + item.id)}>
                                      <div className="assessmenticon"><Stethoscope /></div>
                                      <div className="grow">
                                        <small>{item.assessment_type.toUpperCase()} · {item.time_limit_seconds ? Math.ceil(item.time_limit_seconds / 60) + ' min' : tr('Untimed', 'بدون وقت')}</small>
                                        <h3>{item.title}</h3><p>{item.stem}</p>
                                      </div>
                                      <ChevronRight />
                                    </button>
                                  ))}
                                </div>
                              </ModuleAccessGate>
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </section>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function SpottersPage() {
  return <AssessmentListPage types={['spotter']} titleEn="Image Spotters" titleAr="السبوتر والصور" bodyEn="Identify anatomy from simplified schematic illustrations. Current images are study aids, not real anatomical specimens." bodyAr="تدرّب على تحديد التراكيب من رسومات تشريحية تخطيطية مبسطة. الصور الحالية وسائل مراجعة وليست صور عينات تشريحية حقيقية." productType="osce" />
}

export function VivaBankPage() {
  const nav = useNavigate()
  const tr = useTr()
  const { user } = useAuth()
  const { isAdmin } = useAdmin(user?.id)
  const { year: studentYear } = useStudentYear()
  const [openYears, setOpenYears] = useState<Set<number>>(new Set())
  const [openModules, setOpenModules] = useState<Set<string>>(new Set())
  const lectures = anatomateLectures.filter((lecture) => (isAdmin || !studentYear || lecture.year === studentYear) && lecture.module !== 'ORIENTATION')
  const visibleYears = isAdmin ? anatomateYears : studentYear ? anatomateYears.filter((year) => year.year === studentYear) : anatomateYears

  return (
    <div className="page assessmentpage">
      <div className="pagehead"><div><span className="eyebrow">KIFARO VIVA</span><h1>{tr('Viva Practice', 'تدريب الفايفا')}</h1><p>{tr('Oral-style recall linked to lecture content.', 'تدريب شفهي مرتبط بمحتوى المحاضرات.')}</p></div></div>
      <div className="assessmentyears">
        {visibleYears.map((year) => {
          const yearLectures = lectures.filter((lecture) => lecture.year === year.year)
          if (!yearLectures.length) return null
          const yearOpen = openYears.has(year.year)
          return <section className={yearOpen ? 'assessmentyear open' : 'assessmentyear'} key={year.year}>
            <button className="assessmentyearhead caseaccordionbutton" type="button" aria-expanded={yearOpen} onClick={() => setOpenYears((current) => { const next = new Set(current); next.has(year.year) ? next.delete(year.year) : next.add(year.year); return next })}>
              <div><span className="yearbadge">YEAR {year.year}</span><h2>{tr('Medical Year ' + year.year, 'السنة الطبية ' + year.year)}</h2></div>
              <div className="caseaccordionmeta"><span className="mcqcount">{yearLectures.length}</span><ChevronRight className="caseaccordionchevron" size={22}/></div>
            </button>
            {yearOpen && <div className="assessmentmodules">
              {year.modules.map((module) => {
                const moduleLectures = yearLectures.filter((lecture) => lecture.module === module.code)
                if (!moduleLectures.length) return null
                const key = year.year + ':' + module.slug + ':viva'
                const moduleOpen = openModules.has(key)
                return <div className={moduleOpen ? 'assessmentmodule open' : 'assessmentmodule'} key={module.slug}>
                  <button className="assessmentmodulehead caseaccordionbutton" type="button" aria-expanded={moduleOpen} onClick={() => setOpenModules((current) => { const next = new Set(current); next.has(key) ? next.delete(key) : next.add(key); return next })}>
                    <div><small>{module.code}</small><h3>{module.title}</h3></div>
                    <div className="caseaccordionmeta"><span className="mcqcount">{moduleLectures.length}</span><ChevronRight className="caseaccordionchevron" size={20}/></div>
                  </button>
                  {moduleOpen && <div className="assessmentmodulecontent"><ModuleAccessGate moduleCode={module.code} productType="mcq"><div className="assessmentcards">
                    {moduleLectures.map((lecture) => <button key={lecture.id} className="assessmentcard" onClick={() => nav('/anatomate/lecture/' + lecture.slug + '/viva')}><div className="assessmenticon"><FileQuestion /></div><div className="grow"><small>{module.code}</small><h3>{lecture.title}</h3><p>{tr('Open viva practice', 'افتح تدريب الفايفا')}</p></div><ChevronRight /></button>)}
                  </div></ModuleAccessGate></div>}
                </div>
              })}
            </div>}
          </section>
        })}
      </div>
    </div>
  )
}

export function AssessmentItemPage() {
  const { id } = useParams()
  const { user, loading } = useAuth()
  const nav = useNavigate()
  const tr = useTr()
  if (loading) return <div className="page"><div className="assessmentempty">{tr('Checking your session…', 'جارٍ التحقق من تسجيل الدخول…')}</div></div>
  if (!user) return <div className="page"><div className="assessmentempty">
    <p>{tr('Sign in to open this assessment. Access requires an active subscription for your academic year.', 'سجل الدخول لفتح التقييم. يلزم اشتراك سارٍ للسنة الدراسية الخاصة بك.')}</p>
    <button className="primary" onClick={() => nav('/login')}>{tr('Sign in', 'تسجيل الدخول')}</button>
  </div></div>
  // Remount on account/route changes so old protected content cannot carry over.
  return <AuthenticatedAssessmentItemPage key={`${user.id}:${id}`} />
}

function AuthenticatedAssessmentItemPage() {
  const { id } = useParams()
  const nav = useNavigate()
  const tr = useTr()
  const lang = useLang()
  const { user } = useAuth()
  const [item, setItem] = useState<AssessmentItem | null>(null)
  const [answers, setAnswers] = useState<Record<number, number>>({})
  const [checked, setChecked] = useState<Record<number, boolean>>({})
  const [submitted, setSubmitted] = useState(false)
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null)
  const [timerStarted, setTimerStarted] = useState(false)
  const [nextItemId, setNextItemId] = useState<string | null>(null)
  const [result, setResult] = useState<AssessmentResult | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [loadStatus, setLoadStatus] = useState<number | null>(null)
  const [retryVersion, setRetryVersion] = useState(0)
  const [submitError, setSubmitError] = useState(false)
  const mounted = useRef(false)
  const submissionPending = useRef(false)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  const assessmentError = (status: number | null) => status === 401
    ? tr('Your session has expired. Sign in again to continue.', 'انتهت جلسة الدخول. سجل الدخول مرة أخرى للمتابعة.')
    : status === 403
      ? tr('You do not have active access to this assessment for your academic year.', 'ليس لديك وصول سارٍ لهذا التقييم ضمن سنتك الدراسية.')
      : status === 404
        ? tr('This assessment is not available.', 'هذا التقييم غير متاح.')
        : status === 429
          ? tr('Too many requests. Please wait before trying again.', 'طلبات كثيرة. انتظر قليلًا ثم حاول مرة أخرى.')
          : tr('Could not load the assessment. Please try again.', 'تعذر تحميل التقييم. حاول مرة أخرى.')

  useEffect(() => {
    let active = true
    if (!supabase || !id) {
      setLoadError(assessmentError(null))
      return
    }
    setItem(null)
    setResult(null)
    setSubmitted(false)
    setAnswers({})
    setChecked({})
    setLoadError('')
    setLoadStatus(null)
    setSubmitError(false)
    setSecondsLeft(null)
    setTimerStarted(false)
    setNextItemId(null)

    supabase.functions.invoke('assessment-item', { body: { itemId: id } })
      .then(async ({ data, error }) => {
        if (!active) return
        if (error || data?.error) {
          const status = error?.context?.status ?? null
          setLoadStatus(status)
          setLoadError(assessmentError(status))
          return
        }

        const next = (data?.item || null) as AssessmentItem | null
        if (!next) {
          setLoadStatus(404)
          setLoadError(assessmentError(404))
          return
        }
        setItem(next)
        setSecondsLeft(next?.time_limit_seconds ?? null)
        setTimerStarted(!next?.time_limit_seconds)
        setNextItemId(null)

        if (!next || !supabase) return
        const { data: siblings } = await supabase
          .from('assessment_items')
          .select('id, assessment_type, year, module_code, created_at')
          .eq('published', true)
          .eq('quality_status', 'ready')
          .eq('assessment_type', next.assessment_type)
          .eq('year', next.year)
          .eq('module_code', next.module_code)
          .order('created_at', { ascending: true })

        const list = siblings || []
        if (!active) return
        const currentIndex = list.findIndex((row) => row.id === next.id)
        if (currentIndex >= 0 && list.length > 1) {
          const following = list[(currentIndex + 1) % list.length]
          setNextItemId(following?.id || null)
        }
      }).catch(() => {
        if (active) setLoadError(assessmentError(null))
      })
    return () => { active = false }
  }, [id, retryVersion])

  useEffect(() => {
    if (!timerStarted || submitted || secondsLeft === null || secondsLeft <= 0) return
    const timer = window.setInterval(() => setSecondsLeft((value) => value === null ? null : Math.max(0, value - 1)), 1000)
    return () => window.clearInterval(timer)
  }, [timerStarted, submitted, secondsLeft])

  useEffect(() => {
    if (timerStarted && secondsLeft === 0 && !submitted) void finish()
  }, [secondsLeft, timerStarted, submitted])

  if (loadError) return <div className="page"><div className="assessmentempty" role="status">
    <p>{assessmentError(loadStatus)}</p>
    {loadStatus === 401
      ? <button className="primary" onClick={() => nav('/login')}>{tr('Sign in', 'تسجيل الدخول')}</button>
      : <button className="secondary" onClick={() => setRetryVersion((value) => value + 1)}>{tr('Try again', 'إعادة المحاولة')}</button>}
    <button className="secondary" onClick={() => nav('/assessments')}>{tr('Back to practice', 'العودة للتدريب')}</button>
  </div></div>
  if (!item) return <div className="page"><div className="assessmentempty">{tr('Loading station…', 'جارٍ تحميل المحطة…')}</div></div>

  const questions = item.content?.questions || []
  const checklist = item.content?.checklist || []
  const mediaContext = [item.title, item.stem, item.instructions || '', ...questions.map((q) => q.prompt)].join(' ').toLowerCase()
  const shouldShowMedia = Boolean(item.media_url) && /\b(image|figure|shown|specimen|radiograph|x-ray|xray|ct|mri|scan|ultrasound|diagram|photo|photograph|label|arrow|section|micrograph|karyotype)\b/.test(mediaContext)
  const score = Number(result?.score || 0)
  const maxScore = Number(result?.max_score || 0)

  async function finish() {
    if (!supabase || !user || !item || submissionPending.current || submitted) return
    submissionPending.current = true
    setSubmitting(true)
    setSubmitError(false)
    try {
      const { data, error } = await supabase.functions.invoke('assessment-submit', {
        body: { itemId: item.id, answers, checklist: checked },
      })
      if (!mounted.current) return
      if (error || data?.error) {
        const status = error?.context?.status ?? null
        if ([401, 403, 404].includes(status)) {
          setItem(null)
          setResult(null)
          setAnswers({})
          setChecked({})
          setTimerStarted(false)
          setSecondsLeft(null)
          setLoadStatus(status)
          setLoadError(assessmentError(status))
        } else {
          setSubmitError(true)
        }
        return
      }
      setResult(data as AssessmentResult)
      setSubmitted(true)
    } catch {
      if (mounted.current) setSubmitError(true)
    } finally {
      submissionPending.current = false
      if (mounted.current) setSubmitting(false)
    }
  }

  const minutes = secondsLeft === null ? null : Math.floor(secondsLeft / 60)
  const seconds = secondsLeft === null ? null : secondsLeft % 60

  return (
    <div className="page assessmentpage">
      <div className="assessmentstationhead">
        <div><span className="eyebrow">YEAR {item.year} · {item.module_code} · {item.assessment_type.toUpperCase()}{item.assessment_type === 'case' ? '' : ''}</span><h1>{item.title}</h1></div>
        {secondsLeft !== null && <div className={secondsLeft < 60 ? 'stationtimer urgent' : 'stationtimer'}><Clock3/><strong>{minutes}:{String(seconds).padStart(2,'0')}</strong></div>}
      </div>

      {!timerStarted && item.time_limit_seconds ? (
        <div className="stationstart"><h2>{tr('Ready to start?', 'جاهز تبدأ؟')}</h2><p>{item.instructions || tr('Read the station carefully and complete it before time ends.', 'اقرأ المحطة جيدًا وأكملها قبل انتهاء الوقت.')}</p><button className="primary" onClick={() => setTimerStarted(true)}>{tr('Start station', 'ابدأ المحطة')}</button></div>
      ) : (
        <>
          <section className="stationstem">
            <p>{item.stem}</p>
            {shouldShowMedia && item.media_url && <figure><ProtectedAssessmentImage itemId={item.id} mediaPath={item.media_url} alt={item.media_alt || item.title}/>{item.media_alt && <figcaption>{item.media_alt}</figcaption>}</figure>}
          </section>

          {questions.length > 0 && <div className="stationquestions">
            {questions.map((q, index) => {
              const graded = result?.question_results?.find((row) => row.index === index)
              return <section key={index} className="stationquestion"><h3>Q{index+1}. {q.prompt}</h3><div className="stationoptions">{q.options.map((option, optionIndex) => <button key={option} disabled={submitted} className={answers[index] === optionIndex ? 'selected' : ''} onClick={() => setAnswers((state) => ({...state,[index]:optionIndex}))}><span>{String.fromCharCode(65+optionIndex)}</span>{option}</button>)}</div>{submitted && graded && <div className={graded.is_correct ? 'stationfeedback correct' : 'stationfeedback'}>{graded.explanation || (graded.is_correct ? tr('Correct', 'صحيح') : tr('Review this point', 'راجع هذه النقطة'))}</div>}</section>
            })}
          </div>}

          {checklist.length > 0 && <section className="stationchecklist"><h2>{tr('Station checklist', 'قائمة تقييم المحطة')}</h2><p>{tr('For practice mode, tick each step you completed correctly.', 'في وضع التدريب علّم على كل خطوة نفذتها بصورة صحيحة.')}</p>{checklist.map((row,index)=><label key={index}><input type="checkbox" disabled={submitted} checked={Boolean(checked[index])} onChange={(e)=>setChecked((state)=>({...state,[index]:e.target.checked}))}/><span>{row.label}</span><strong>{row.marks}</strong></label>)}</section>}

          {submitError && <p role="alert">{tr('Could not submit assessment. Your answers are kept; try finishing again.', 'تعذر إرسال التقييم. إجاباتك محفوظة هنا؛ حاول الإنهاء مرة أخرى.')}</p>}
          {!submitted ? <div className="stationactions"><button className="primary" disabled={submitting} onClick={() => void finish()}>{submitting ? tr('Checking…', 'جارٍ التصحيح…') : tr('Finish assessment', 'إنهاء التقييم')}</button></div> : <section className="stationresult"><CheckCircle2/><div><small>{tr('Result', 'النتيجة')}</small><strong>{score}/{maxScore}</strong><p>{result?.key_points?.length ? tr('Key points to review:', 'نقاط للمراجعة:') + ' ' + result.key_points.join(' · ') : tr('Attempt saved to your progress.', 'تم حفظ المحاولة في تقدمك.')}</p></div><div className="stationresultactions"><button className="secondary" onClick={()=>{setAnswers({});setChecked({});setResult(null);setSubmitted(false);setLoadError('');setSubmitError(false);setSecondsLeft(item.time_limit_seconds);setTimerStarted(!item.time_limit_seconds)}}><RotateCcw size={17}/>{tr('Try again', 'إعادة المحاولة')}</button>{nextItemId && <button className="primary" onClick={()=>nav('/assessments/item/' + nextItemId)}>{item.assessment_type === 'case' ? tr('Next Case', 'الحالة التالية') : tr('Next Station', 'المحطة التالية')}<ChevronRight size={17}/></button>}</div></section>}
        </>
      )}
    </div>
  )
}
