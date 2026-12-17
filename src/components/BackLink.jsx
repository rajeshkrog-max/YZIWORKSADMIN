import { Link, useNavigate } from 'react-router-dom'

/** Back to the page they came from in this tab. Someone who opened this page directly gets a link to `to`. */
export default function BackLink({ to, label, className }) {
  const navigate = useNavigate()
  // react-router counts the entries it made in this tab; 0 means there is nothing of ours to go back to.
  if (window.history.state?.idx > 0) {
    return <button type="button" onClick={() => navigate(-1)} className={className}>← Back</button>
  }
  return <Link to={to} className={className}>← {label}</Link>
}
