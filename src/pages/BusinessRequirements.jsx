import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import MpShell from '../components/marketplace/MpShell'
import EngagementsCard from '../components/marketplace/EngagementsCard'
import RequirementsList from '../components/marketplace/RequirementsList'
import { BTN_GHOST, BTN_PRIMARY, EmptyState, Notice, PageHeader, Spinner } from '../components/marketplace/ui'
import { useMe } from '../components/marketplace/useMe'
import { getMyBusiness } from '../services/businessService'

/** My Requirements (22 Dec 2026): where a business follows every requirement it sent, and the people placed with it. */
export default function BusinessRequirements() {
  const { me, loading } = useMe()
  const navigate = useNavigate()
  const [business, setBusiness] = useState(undefined)
  useEffect(() => {
    document.title = 'My Requirements · YZI Works'
  }, [])
  useEffect(() => {
    if (!loading && !me) navigate('/signin?next=%2Fbusiness%2Frequirements', { replace: true })
  }, [loading, me, navigate])
  const userId = me?.id
  useEffect(() => {
    if (!userId) return
    getMyBusiness().then((r) => setBusiness(r.ok ? r.data.business : null))
  }, [userId])

  if (!me || business === undefined) return <MpShell><Spinner /></MpShell>
  if (!business) {
    return (
      <MpShell>
        <PageHeader title="My Requirements" />
        <div className="mt-8 max-w-xl">
          <EmptyState icon3d="business" title="Add your business first" action={<Link to="/business" className={BTN_PRIMARY}>Add your business</Link>}>
            Once our team approves your business, you can send requirements and follow them here.
          </EmptyState>
        </div>
      </MpShell>
    )
  }
  const approved = business.approvalStatus === 'approved'
  return (
    <MpShell>
      <PageHeader
        title="My Requirements"
        subtitle={approved ? `Everything ${business.name} has asked us for, and where each one stands.` : undefined}
        actions={approved && (
          <>
            <Link to="/business/talent" className={BTN_GHOST}>Find people</Link>
            <Link to="/business/requirements/new" className={BTN_PRIMARY}>Send a requirement</Link>
          </>
        )}
      />
      <div className="mt-8 space-y-8">
        {!approved && <Notice tone="info">You can send requirements as soon as our team approves your business. <Link to="/business" className="underline underline-offset-2">See my business</Link></Notice>}
        {approved && (
          <>
            <RequirementsList />
            <EngagementsCard title="People placed with you" />
          </>
        )}
      </div>
    </MpShell>
  )
}
