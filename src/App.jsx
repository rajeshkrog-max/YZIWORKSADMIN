import { lazy, Suspense, useEffect } from 'react'
import { BrowserRouter, Navigate, Routes, Route, useLocation, useNavigationType } from 'react-router-dom'
import Home from './pages/Home'
import ApplicationProcess from './pages/ApplicationProcess'
import AboutUs from './pages/AboutUs'
import MeetSera from './pages/MeetSera'
import Policies from './pages/Policies'
import NotFound from './pages/NotFound'
import AnnouncementBar from './components/AnnouncementBar'

// Marketplace (spec 0007): loaded on demand so the existing pages stay as light as before.
const Jobs = lazy(() => import('./pages/Jobs'))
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
const Business = lazy(() => import('./pages/Business'))
const BusinessRequirement = lazy(() => import('./pages/BusinessRequirement'))
const HrEmployers = lazy(() => import('./pages/HrEmployers'))
const BusinessTalent = lazy(() => import('./pages/BusinessTalent'))
const HrEngagements = lazy(() => import('./pages/HrEngagements'))
const HrMatching = lazy(() => import('./pages/HrMatching'))
const HrUsage = lazy(() => import('./pages/HrUsage'))
const HrAlerts = lazy(() => import('./pages/HrAlerts'))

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
          <Route path="/jobs" element={<Jobs />} />
          <Route path="/jobs/:refSlug" element={<JobDetail />} />
          <Route path="/signin" element={<SignIn />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/my-work" element={<MyWork />} />
          <Route path="/assessment" element={<Assessment />} />
          <Route path="/business" element={<Business />} />
          <Route path="/business/assessment" element={<Assessment kind="employer" />} />
          <Route path="/business/talent" element={<BusinessTalent />} />
          <Route path="/business/requirements/new" element={<BusinessRequirement />} />
          <Route path="/hr" element={<Navigate to="/hr/jobs" replace />} />
          <Route path="/hr/jobs" element={<HrJobs />} />
          <Route path="/hr/jobs/new" element={<HrJobEdit />} />
          <Route path="/hr/jobs/import" element={<Navigate to="/hr/import" replace />} />
          <Route path="/hr/jobs/:ref" element={<HrJobEdit />} />
          <Route path="/hr/import" element={<HrJobImport />} />
          <Route path="/hr/imports/:id" element={<HrImportRun />} />
          <Route path="/hr/team" element={<HrTeam />} />
          <Route path="/hr/lists" element={<HrLists />} />
          <Route path="/hr/intake" element={<HrIntake />} />
          <Route path="/hr/applications" element={<HrApplications />} />
          <Route path="/hr/payments" element={<HrPayments />} />
          <Route path="/hr/employers" element={<HrEmployers />} />
          <Route path="/hr/engagements" element={<HrEngagements />} />
          <Route path="/hr/matching" element={<HrMatching />} />
          <Route path="/hr/usage" element={<HrUsage />} />
          <Route path="/hr/alerts" element={<HrAlerts />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}

export default App
