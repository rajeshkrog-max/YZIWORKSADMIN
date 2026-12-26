import { lazy, Suspense, useEffect } from 'react'
import { BrowserRouter, Navigate, Routes, Route, useLocation, useNavigationType } from 'react-router-dom'
import Home from './pages/Home'
import ApplicationProcess from './pages/ApplicationProcess'
import AboutUs from './pages/AboutUs'
import MeetSera from './pages/MeetSera'
import Policies from './pages/Policies'
import NotFound from './pages/NotFound'
import AnnouncementBar from './components/AnnouncementBar'

import Jobs from './pages/Jobs'
import Business from './pages/Business'

// Marketplace (spec 0007): auth/HR pages load on demand so the public pages stay light;
// Jobs (/work) and Business (/business) stay eager so crawlers and visitors never see a blank fallback shell.
const JobDetail = lazy(() => import('./pages/JobDetail'))
const SignIn = lazy(() => import('./pages/SignIn'))
const Profile = lazy(() => import('./pages/Profile'))
const MyWork = lazy(() => import('./pages/MyWork'))
const HrJobs = lazy(() => import('./pages/HrJobs'))
const HrJobEdit = lazy(() => import('./pages/HrJobEdit'))
const HrJobImport = lazy(() => import('./pages/HrJobImport'))
const HrImportRun = lazy(() => import('./pages/HrImportRun'))
const HrTeam = lazy(() => import('./pages/HrTeam'))
const HrLists = lazy(() => import('./pages/HrLists'))
const HrIntake = lazy(() => import('./pages/HrIntake'))
const HrApplications = lazy(() => import('./pages/HrApplications'))
const HrPayments = lazy(() => import('./pages/HrPayments'))
const Assessment = lazy(() => import('./pages/Assessment'))
const BusinessRequirement = lazy(() => import('./pages/BusinessRequirement'))
const BusinessRequirements = lazy(() => import('./pages/BusinessRequirements'))
const HrEmployers = lazy(() => import('./pages/HrEmployers'))
const BusinessTalent = lazy(() => import('./pages/BusinessTalent'))
const HrEngagements = lazy(() => import('./pages/HrEngagements'))
const HrMatching = lazy(() => import('./pages/HrMatching'))
const HrUsage = lazy(() => import('./pages/HrUsage'))
const HrDataCheck = lazy(() => import('./pages/HrDataCheck'))
const HrWebApplications = lazy(() => import('./pages/HrWebApplications'))
const HrAlerts = lazy(() => import('./pages/HrAlerts'))

/** Old addresses keep working (links already sent by WhatsApp and email): /jobs, /my-work and /hr moved on 22 Dec 2026. */
function MovedTo({ from, to }) {
  const { pathname, search, hash } = useLocation()
  return <Navigate to={`${to}${pathname.slice(from.length)}${search}${hash}`} replace />
}

/** A new page starts at the top. Back, forward and #links keep their own position. */
function ScrollToTop() {
  const { pathname, hash } = useLocation()
  const type = useNavigationType()
  useEffect(() => {
    if (type !== 'POP' && !hash) window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a change of page scrolls, not a #link
  }, [pathname])
  return null
}

function App() {
  return (
    <BrowserRouter>
      <ScrollToTop />
      <AnnouncementBar />
      <Suspense fallback={<div className="min-h-screen bg-surface" />}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/application-process" element={<ApplicationProcess />} />
          <Route path="/about" element={<AboutUs />} />
          <Route path="/meet-sera" element={<MeetSera />} />
          <Route path="/terms" element={<Policies page="terms" />} />
          <Route path="/refund-policy" element={<Policies page="refund" />} />
          <Route path="/jobs" element={<MovedTo from="/jobs" to="/work" />} />
          <Route path="/jobs/*" element={<MovedTo from="/jobs" to="/work" />} />
          <Route path="/my-work" element={<MovedTo from="/my-work" to="/dashboard" />} />
          <Route path="/hr/*" element={<MovedTo from="/hr" to="/recruitment" />} />
          <Route path="/work" element={<Jobs />} />
          <Route path="/work/:refSlug" element={<JobDetail />} />
          <Route path="/signin" element={<SignIn />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/dashboard" element={<MyWork />} />
          <Route path="/assessment" element={<Assessment />} />
          <Route path="/business" element={<Business />} />
          <Route path="/business/assessment" element={<Assessment kind="employer" />} />
          <Route path="/business/talent" element={<BusinessTalent />} />
          <Route path="/business/requirements" element={<BusinessRequirements />} />
          <Route path="/business/requirements/new" element={<BusinessRequirement />} />
          <Route path="/hr" element={<Navigate to="/recruitment/jobs" replace />} />
          <Route path="/recruitment" element={<Navigate to="/recruitment/jobs" replace />} />
          <Route path="/recruitment/jobs" element={<HrJobs />} />
          <Route path="/recruitment/jobs/new" element={<HrJobEdit />} />
          <Route path="/recruitment/jobs/import" element={<Navigate to="/recruitment/import" replace />} />
          <Route path="/recruitment/jobs/:ref" element={<HrJobEdit />} />
          <Route path="/recruitment/import" element={<HrJobImport />} />
          <Route path="/recruitment/imports/:id" element={<HrImportRun />} />
          <Route path="/recruitment/team" element={<HrTeam />} />
          <Route path="/recruitment/lists" element={<HrLists />} />
          <Route path="/recruitment/intake" element={<HrIntake />} />
          <Route path="/recruitment/applications" element={<HrApplications />} />
          <Route path="/recruitment/payments" element={<HrPayments />} />
          <Route path="/recruitment/employers" element={<HrEmployers />} />
          <Route path="/recruitment/engagements" element={<HrEngagements />} />
          <Route path="/recruitment/matching" element={<HrMatching />} />
          <Route path="/recruitment/usage" element={<HrUsage />} />
          <Route path="/recruitment/data-check" element={<HrDataCheck />} />
          <Route path="/recruitment/web-applications" element={<HrWebApplications />} />
          <Route path="/recruitment/alerts" element={<HrAlerts />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}

export default App
