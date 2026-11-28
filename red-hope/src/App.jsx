
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase, isSupabaseConfigured } from './lib/supabase';
import {
  Activity, Award, Bell, Check, CheckCircle2, Clock, Droplet,
  HeartHandshake, History, LayoutDashboard, LogOut, MapPin,
  Menu, Plus, Search, Settings, ShieldAlert, User, Users, X
} from 'lucide-react';

const GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

const emptyProfile = {
  full_name: '',
  phone: '',
  blood_group: '',
  address: '',
  city: '',
  latitude: '',
  longitude: '',
  available: true,
  last_donation_date: ''
};

const fmt = (v) => v ? new Date(v).toLocaleString() : 'Not specified';

export default function App() {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(emptyProfile);
  const [page, setPage] = useState('dashboard');

  const [authMode, setAuthMode] = useState('login');
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState('');

  const [requests, setRequests] = useState([]);
  const [myRequests, setMyRequests] = useState([]);
  const [donations, setDonations] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [acceptances, setAcceptances] = useState([]);

  const [filterGroup, setFilterGroup] = useState('');
  const [filterCity, setFilterCity] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);

  const [auth, setAuth] = useState({
    email: '',
    password: '',
    name: ''
  });

  const [requestForm, setRequestForm] = useState({
    patient_name: '',
    blood_group: '',
    units: 1,
    hospital_name: '',
    address: '',
    city: '',
    required_at: '',
    contact_phone: '',
    is_emergency: false,
    notes: ''
  });

  const [profileForm, setProfileForm] = useState(emptyProfile);

  const flash = (message) => {
    setNotice(message);
    window.setTimeout(() => setNotice(''), 4500);
  };

  // LOAD ALL USER DATA
  const loadAll = useCallback(async (uid) => {
    if (!supabase || !uid) return;

    const [p, r, m, d, n, a] = await Promise.all([
      supabase.from('profiles')
        .select('*')
        .eq('id', uid)
        .maybeSingle(),

      supabase.from('blood_requests')
        .select('*, requester:profiles!blood_requests_requester_id_fkey(full_name,phone,blood_group,city)')
        .in('status', ['pending', 'accepted', 'partially_fulfilled'])
        .order('is_emergency', { ascending: false })
        .order('created_at', { ascending: false }),

      supabase.from('blood_requests')
        .select('*, donor:profiles!blood_requests_accepted_by_fkey(full_name,phone,blood_group)')
        .eq('requester_id', uid)
        .order('created_at', { ascending: false }),

      supabase.from('donations')
        .select('*, donor:profiles!donations_donor_id_fkey(full_name), receiver:profiles!donations_receiver_id_fkey(full_name)')
        .or(`donor_id.eq.${uid},receiver_id.eq.${uid}`)
        .order('confirmed_at', { ascending: false }),

      supabase.from('notifications')
        .select('*')
        .eq('user_id', uid)
        .order('created_at', { ascending: false })
        .limit(30),

      supabase.from('blood_requests')
        .select('*, requester:profiles!blood_requests_requester_id_fkey(full_name,phone)')
        .eq('accepted_by', uid)
        .order('created_at', { ascending: false })
    ]);

    if (p.data) {
      setProfile({ ...emptyProfile, ...p.data });
      setProfileForm({ ...emptyProfile, ...p.data });
    }

    if (r.data) setRequests(r.data);
    if (m.data) setMyRequests(m.data);
    if (d.data) setDonations(d.data);
    if (n.data) setNotifications(n.data);
    if (a.data) setAcceptances(a.data);

  }, []);

  // AUTHENTICATION
  useEffect(() => {
    if (!supabase) return;

    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
    });

    const {
      data: { subscription }
    } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s);
    });

    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (session?.user) {
      loadAll(session.user.id);
    } else {
      setProfile(emptyProfile);
      setProfileForm(emptyProfile);
    }
  }, [session, loadAll]);

  const refresh = () =>
    session?.user && loadAll(session.user.id);

  // LOGIN
  const signIn = async (e) => {
    e.preventDefault();
    setLoading(true);

    const { error } = await supabase.auth.signInWithPassword({
      email: auth.email.trim(),
      password: auth.password
    });

    setLoading(false);

    if (error) flash(error.message);
  };

  // REGISTRATION
  const signUp = async (e) => {
    e.preventDefault();

    const fullName = (auth.name || '').trim();

    if (!fullName) {
      flash('Full name is required.');
      return;
    }

    if (!auth.email.trim()) {
      flash('Email address is required.');
      return;
    }

    if (auth.password.length < 6) {
      flash('Password must be at least 6 characters.');
      return;
    }

    setLoading(true);

    const { data, error } = await supabase.auth.signUp({
      email: auth.email.trim(),
      password: auth.password,
      options: {
        data: {
          full_name: fullName
        }
      }
    });

    setLoading(false);

    if (error) {
      flash(error.message);
    } else if (data.session) {
      flash('Account created. Complete your profile with your contact number.');
    } else {
      flash('Account created. Please log in to continue.');
    }
  };

  // LOGOUT
  const signOut = async () => {
    await supabase.auth.signOut();
    setPage('dashboard');
  };

  // PHONE VALIDATION
  const isValidPhone = (phone) => {
    const normalized = phone.replace(/[\s()-]/g, '');
    return /^\+?\d{7,15}$/.test(normalized);
  };

  // SAVE PROFILE
  const saveProfile = async (e) => {
    e.preventDefault();

    const fullName = (profileForm.full_name || '').trim();
    const phone = (profileForm.phone || '').trim();

    if (!fullName) {
      flash('Full name is required.');
      return;
    }

    if (!phone) {
      flash('Contact number is required.');
      return;
    }

    if (!isValidPhone(phone)) {
      flash('Enter a valid contact number (7–15 digits).');
      return;
    }

    if (!profileForm.blood_group) {
      flash('Please select your blood group.');
      return;
    }

    setLoading(true);

    const payload = {
      ...profileForm,
      id: session.user.id,
      full_name: fullName,
      phone,
      latitude: profileForm.latitude === ''
        ? null
        : Number(profileForm.latitude),
      longitude: profileForm.longitude === ''
        ? null
        : Number(profileForm.longitude)
    };

    const { error } = await supabase
      .from('profiles')
      .upsert(payload);

    setLoading(false);

    if (error) {
      flash(error.message);
    } else {
      setProfile({ ...emptyProfile, ...payload });
      setProfileForm({ ...emptyProfile, ...payload });
      flash('Profile updated successfully.');
      await refresh();
    }
  };

  // CREATE BLOOD REQUEST
  const createRequest = async (e) => {
    e.preventDefault();

    if (
      !(profile.full_name || '').trim() ||
      !(profile.phone || '').trim() ||
      !profile.blood_group
    ) {
      flash('Please complete your profile first.');
      setPage('profile');
      return;
    }

    setLoading(true);

    const payload = {
      ...requestForm,
      requester_id: session.user.id,
      units: Number(requestForm.units),
      required_at: requestForm.required_at
        ? new Date(requestForm.required_at).toISOString()
        : null
    };

    const { error } = await supabase
      .from('blood_requests')
      .insert(payload);

    setLoading(false);

    if (error) {
      flash(error.message);
    } else {
      flash('Blood request published.');

      setRequestForm({
        patient_name: '',
        blood_group: '',
        units: 1,
        hospital_name: '',
        address: '',
        city: '',
        required_at: '',
        contact_phone: '',
        is_emergency: false,
        notes: ''
      });

      setPage('my-requests');
      refresh();
    }
  };

  // ACCEPT BLOOD REQUEST
  const acceptRequest = async (id) => {
    if (
      !(profile.full_name || '').trim() ||
      !(profile.phone || '').trim() ||
      !profile.blood_group
    ) {
      flash('Complete your profile before accepting a request.');
      setPage('profile');
      return;
    }

    setLoading(true);

    const { error } = await supabase.rpc(
      'accept_blood_request',
      { request_id: id }
    );

    setLoading(false);

    if (error) {
      flash(error.message);
    } else {
      flash('Request accepted successfully.');
      refresh();
    }
  };

  // CONFIRM DONATION
  const confirmDonation = async (id) => {
    if (!window.confirm(
      'Confirm that the blood donation has actually been completed?'
    )) return;

    setLoading(true);

    const { error } = await supabase.rpc(
      'confirm_blood_donation',
      { request_id: id }
    );

    setLoading(false);

    if (error) {
      flash(error.message);
    } else {
      flash('Donation confirmed. History and achievements updated.');
      refresh();
    }
  };

  // NOTIFICATION READ
  const markRead = async (id) => {
    const { error } = await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('id', id);

    if (error) flash(error.message);
    else refresh();
  };

  // SAVE LOCATION
  const locateMe = () => {
    if (
      !(profileForm.full_name || '').trim() ||
      !(profileForm.phone || '').trim() ||
      !profileForm.blood_group
    ) {
      flash('Enter your name, phone and blood group first.');
      return;
    }

    if (!isValidPhone(profileForm.phone.trim())) {
      flash('Enter a valid contact number first.');
      return;
    }

    if (!navigator.geolocation) {
      flash('Geolocation is not supported by this browser.');
      return;
    }

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const f = {
          ...profileForm,
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude
        };

        setProfileForm(f);

        const { error } = await supabase
          .from('profiles')
          .upsert({
            ...f,
            id: session.user.id
          });

        if (error) {
          flash(error.message);
        } else {
          setProfile({ ...emptyProfile, ...f });
          flash('Your location has been saved.');
          refresh();
        }
      },
      () => flash('Location permission was not granted.')
    );
  };

  // FILTER REQUESTS
  const filteredRequests = useMemo(() =>
    requests.filter(r =>
      r.requester_id !== session?.user?.id &&
      (!filterGroup || r.blood_group === filterGroup) &&
      (!filterCity ||
        `${r.city || ''} ${r.address || ''}`
          .toLowerCase()
          .includes(filterCity.toLowerCase()))
    ),
    [requests, filterGroup, filterCity, session]
  );

  const totalDonations = donations.filter(
    d => d.donor_id === session?.user?.id
  ).length;

  const unread = notifications.filter(n => !n.is_read).length;

  const profileIncomplete =
    !(profile.full_name || '').trim() ||
    !(profile.phone || '').trim() ||
    !profile.blood_group;

  const achievements = [
    { count: 1, title: 'First Hero', desc: 'Complete your first donation', icon: '🩸' },
    { count: 5, title: 'Silver Hero', desc: 'Complete 5 donations', icon: '🥈' },
    { count: 10, title: 'Golden Hero', desc: 'Complete 10 donations', icon: '🏅' },
    { count: 20, title: 'Life Saver', desc: 'Complete 20 donations', icon: '🛡️' },
    { count: 50, title: 'Red Hope Legend', desc: 'Complete 50 donations', icon: '👑' }
  ];

  if (!isSupabaseConfigured) return <SetupScreen />;

  if (!session) {
    return (
      <AuthScreen
        mode={authMode}
        setMode={setAuthMode}
        auth={auth}
        setAuth={setAuth}
        signIn={signIn}
        signUp={signUp}
        loading={loading}
        notice={notice}
      />
    );
  }

  const nav = [
    ['dashboard', 'Dashboard', LayoutDashboard],
    ['find', 'Find Needer', Search],
    ['create', 'Request Blood', Plus],
    ['my-requests', 'My Requests', Activity],
    ['accepted', 'Accepted Requests', HeartHandshake],
    ['history', 'History', History],
    ['achievements', 'Achievements', Award],
    ['notifications', 'Notifications', Bell],
    ['profile', 'My Profile', User]
  ];

  return (
    <div className="app-shell">

      <aside className={`sidebar ${menuOpen ? 'open' : ''}`}>
        <div className="brand">
          <span className="brand-mark">
            <Droplet fill="currentColor" />
          </span>
          <div>
            <b>RED HOPE</b>
            <small>Blood Donators Network</small>
          </div>
        </div>

        <div className="side-label">WORKSPACE</div>

        <nav>
          {nav.map(([id, label, Icon]) => (
            <button
              key={id}
              className={page === id ? 'nav-item active' : 'nav-item'}
              onClick={() => {
                setPage(id);
                setMenuOpen(false);
              }}
            >
              <Icon size={18} />
              <span>{label}</span>
              {id === 'notifications' && unread > 0 &&
                <i className="nav-count">{unread}</i>
              }
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="mini-profile">
            <div className="avatar">
              {(profile.full_name || session.user.email || 'U')
                .slice(0, 1).toUpperCase()}
            </div>
            <div>
              <b>{profile.full_name || 'Your account'}</b>
              <small>{profile.blood_group || 'Blood group not set'}</small>
            </div>
          </div>

          <button className="nav-item" onClick={signOut}>
            <LogOut size={18} />
            Sign out
          </button>
        </div>
      </aside>

      <main className="main-area">

        <header className="topbar">
          <button
            className="icon-btn mobile-menu"
            onClick={() => setMenuOpen(!menuOpen)}
          >
            <Menu />
          </button>

          <div>
            <span className="eyebrow">YOUR COMMUNITY. YOUR IMPACT.</span>
            <h1>{nav.find(n => n[0] === page)?.[1] || 'Dashboard'}</h1>
          </div>

          <div className="top-actions">
            <button
              className="icon-btn"
              onClick={() => setPage('notifications')}
              aria-label="Notifications"
            >
              <Bell size={19} />
              {unread > 0 && <i className="dot" />}
            </button>

            <div className="top-user">
              <div className="avatar">
                {(profile.full_name || 'U').slice(0, 1).toUpperCase()}
              </div>
              <span>{profile.full_name || session.user.email}</span>
            </div>
          </div>
        </header>

        {notice && (
          <div className="toast" onClick={() => setNotice('')}>
            {notice}
            <X size={16} />
          </div>
        )}

        {profileIncomplete && (
          <div className="banner">
            <b>Complete your profile.</b>
            Your full name, contact number and blood group are required.
            <button onClick={() => setPage('profile')}>
              Complete profile →
            </button>
          </div>
        )}

        {/* DASHBOARD */}
        {page === 'dashboard' && (
          <>
            <div className="welcome">
              <div>
                <span className="eyebrow light">WELCOME BACK</span>
                <h2>{profile.full_name || 'Blood hero'} 👋</h2>
                <p>One account. Two ways to save lives.</p>
              </div>

              <button
                className="btn btn-white"
                onClick={() => setPage('create')}
              >
                <Plus size={17} /> Create blood request
              </button>
            </div>

            <div className="stats-grid">
              <Stat icon={Droplet} label="Donations completed" value={totalDonations} />
              <Stat icon={HeartHandshake} label="Requests I accepted" value={acceptances.length} />
              <Stat icon={Activity} label="My blood requests" value={myRequests.length} />
              <Stat
                icon={Award}
                label="Achievements earned"
                value={achievements.filter(a => totalDonations >= a.count).length}
              />
            </div>

            <div className="content-grid">
              <section className="panel">
                <div className="panel-head">
                  <div>
                    <h3>Nearby blood requests</h3>
                    <p>People who currently need blood</p>
                  </div>
                  <button className="text-btn" onClick={() => setPage('find')}>
                    View all →
                  </button>
                </div>

                <RequestList
                  items={filteredRequests.slice(0, 4)}
                  currentUser={session.user.id}
                  accept={acceptRequest}
                  loading={loading}
                />
              </section>

              <section className="panel quick-panel">
                <h3>Quick actions</h3>

                <button className="quick-action" onClick={() => setPage('find')}>
                  <span className="quick-icon red"><Search /></span>
                  <span>
                    <b>Find someone to help</b>
                    <small>Browse blood requests</small>
                  </span>
                </button>

                <button className="quick-action" onClick={() => setPage('create')}>
                  <span className="quick-icon blue"><Plus /></span>
                  <span>
                    <b>Request blood</b>
                    <small>For yourself or someone else</small>
                  </span>
                </button>

                <button className="quick-action" onClick={() => setPage('history')}>
                  <span className="quick-icon gold"><History /></span>
                  <span>
                    <b>Donation history</b>
                    <small>See your impact</small>
                  </span>
                </button>

                <div className="availability">
                  <div>
                    <b>Available to donate?</b>
                    <small>Let nearby people know</small>
                  </div>

                  <button
                    className={`toggle ${profile.available ? 'on' : ''}`}
                    onClick={async () => {
                      const v = !profile.available;

                      const { error } = await supabase
                        .from('profiles')
                        .upsert({
                          ...profile,
                          id: session.user.id,
                          available: v
                        });

                      if (error) {
                        flash(error.message);
                      } else {
                        setProfile({ ...profile, available: v });
                        setProfileForm({ ...profileForm, available: v });
                      }
                    }}
                  >
                    <span />
                  </button>
                </div>
              </section>
            </div>
          </>
        )}

        {/* FIND NEEDER */}
        {page === 'find' && (
          <section className="panel">
            <div className="panel-head">
              <div>
                <h3>Find Needer</h3>
                <p>Accept a request to offer help. Your contact details will be shared with the requester.</p>
              </div>
            </div>

            <div className="filters">
              <label>
                <span>Blood group</span>
                <select
                  value={filterGroup}
                  onChange={e => setFilterGroup(e.target.value)}
                >
                  <option value="">All groups</option>
                  {GROUPS.map(g => <option key={g}>{g}</option>)}
                </select>
              </label>

              <label className="grow">
                <span>City or area</span>
                <input
                  placeholder="Search location"
                  value={filterCity}
                  onChange={e => setFilterCity(e.target.value)}
                />
              </label>

              <button
                className="btn btn-outline"
                onClick={() => {
                  setFilterGroup('');
                  setFilterCity('');
                }}
              >
                Clear
              </button>
            </div>

            <RequestList
              items={filteredRequests}
              currentUser={session.user.id}
              accept={acceptRequest}
              loading={loading}
            />
          </section>
        )}

        {/* CREATE REQUEST */}
        {page === 'create' && (
          <section className="panel form-panel">
            <div className="panel-head">
              <div>
                <h3>Create a blood request</h3>
                <p>Submit accurate details so a donor can reach the patient.</p>
              </div>
            </div>

            <form onSubmit={createRequest} className="form-grid">
              <Field label="Patient name" required>
                <input
                  required
                  value={requestForm.patient_name}
                  onChange={e => setRequestForm({
                    ...requestForm,
                    patient_name: e.target.value
                  })}
                  placeholder="Patient's full name"
                />
              </Field>

              <Field label="Blood group" required>
                <select
                  required
                  value={requestForm.blood_group}
                  onChange={e => setRequestForm({
                    ...requestForm,
                    blood_group: e.target.value
                  })}
                >
                  <option value="">Select blood group</option>
                  {GROUPS.map(g => <option key={g}>{g}</option>)}
                </select>
              </Field>

              <Field label="Units needed" required>
                <input
                  type="number"
                  min="1"
                  max="10"
                  required
                  value={requestForm.units}
                  onChange={e => setRequestForm({
                    ...requestForm,
                    units: e.target.value
                  })}
                />
              </Field>

              <Field label="Required date and time">
                <input
                  type="datetime-local"
                  value={requestForm.required_at}
                  onChange={e => setRequestForm({
                    ...requestForm,
                    required_at: e.target.value
                  })}
                />
              </Field>

              <Field label="Hospital / clinic" required>
                <input
                  required
                  value={requestForm.hospital_name}
                  onChange={e => setRequestForm({
                    ...requestForm,
                    hospital_name: e.target.value
                  })}
                  placeholder="Hospital name"
                />
              </Field>

              <Field label="City / area" required>
                <input
                  required
                  value={requestForm.city}
                  onChange={e => setRequestForm({
                    ...requestForm,
                    city: e.target.value
                  })}
                  placeholder="City or area"
                />
              </Field>

              <Field label="Full address" required wide>
                <input
                  required
                  value={requestForm.address}
                  onChange={e => setRequestForm({
                    ...requestForm,
                    address: e.target.value
                  })}
                  placeholder="Hospital address"
                />
              </Field>

              <Field label="Contact phone" required>
                <input
                  required
                  value={requestForm.contact_phone}
                  onChange={e => setRequestForm({
                    ...requestForm,
                    contact_phone: e.target.value
                  })}
                  placeholder="Phone number"
                />
              </Field>

              <Field label="Additional notes">
                <input
                  value={requestForm.notes}
                  onChange={e => setRequestForm({
                    ...requestForm,
                    notes: e.target.value
                  })}
                  placeholder="Optional details"
                />
              </Field>

              <label className="emergency-check wide">
                <input
                  type="checkbox"
                  checked={requestForm.is_emergency}
                  onChange={e => setRequestForm({
                    ...requestForm,
                    is_emergency: e.target.checked
                  })}
                />
                <span>
                  <ShieldAlert size={18} />
                  <b>Mark as emergency</b>
                  <small>Nearby eligible donors may receive an alert.</small>
                </span>
              </label>

              <div className="wide form-actions">
                <button className="btn btn-primary" disabled={loading}>
                  {loading ? 'Publishing…' : 'Publish blood request'}
                </button>
              </div>
            </form>
          </section>
        )}

        {/* MY REQUESTS */}
        {page === 'my-requests' && (
          <section className="panel">
            <div className="panel-head">
              <div>
                <h3>My blood requests</h3>
                <p>Requests you created and their current status.</p>
              </div>

              <button
                className="btn btn-primary"
                onClick={() => setPage('create')}
              >
                <Plus size={16} /> New request
              </button>
            </div>

            <RequestTable
              items={myRequests}
              own
              onConfirm={confirmDonation}
              loading={loading}
            />
          </section>
        )}

        {/* ACCEPTED REQUESTS */}
        {page === 'accepted' && (
          <section className="panel">
            <div className="panel-head">
              <div>
                <h3>Requests I accepted</h3>
                <p>Requests where you offered to donate.</p>
              </div>
            </div>

            <RequestTable
              items={acceptances}
              accepted
              onConfirm={confirmDonation}
              loading={loading}
            />
          </section>
        )}

        {/* HISTORY */}
        {page === 'history' && (
          <section className="panel">
            <div className="panel-head">
              <div>
                <h3>Blood activity history</h3>
                <p>Your completed donations and received blood.</p>
              </div>
            </div>

            {donations.length === 0 ? (
              <Empty
                title="No completed activity yet"
                text="Your confirmed donations and received blood will appear here."
              />
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Activity</th>
                      <th>Other person</th>
                      <th>Confirmed</th>
                      <th>Request</th>
                    </tr>
                  </thead>

                  <tbody>
                    {donations.map(d => (
                      <tr key={d.id}>
                        <td>
                          <span className="status complete">Completed</span>
                          <small>
                            {d.donor_id === session.user.id
                              ? 'Donation'
                              : 'Blood received'}
                          </small>
                        </td>

                        <td>
                          {d.donor_id === session.user.id
                            ? (d.receiver?.full_name || 'Receiver')
                            : (d.donor?.full_name || 'Donor')}
                        </td>

                        <td>{fmt(d.confirmed_at)}</td>
                        <td>{d.blood_group} · {d.units} unit(s)</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {/* ACHIEVEMENTS */}
        {page === 'achievements' && (
          <section className="panel">
            <div className="panel-head">
              <div>
                <h3>Your achievements</h3>
                <p>Badges are earned only after a receiver confirms a completed donation.</p>
              </div>
            </div>

            <div className="achievement-grid">
              {achievements.map(a => (
                <div
                  className={`achievement ${totalDonations >= a.count ? 'earned' : ''}`}
                  key={a.title}
                >
                  <span>{a.icon}</span>
                  <b>{a.title}</b>
                  <small>{a.desc}</small>
                  <em>
                    {totalDonations >= a.count
                      ? 'Earned'
                      : `${Math.max(0, a.count - totalDonations)} more to unlock`}
                  </em>
                </div>
              ))}
            </div>

            <div className="progress-block">
              <div>
                <b>Donation progress</b>
                <span>{totalDonations} completed</span>
              </div>

              <div className="progress">
                <i style={{
                  width: `${Math.min(100, totalDonations / 50 * 100)}%`
                }} />
              </div>
            </div>
          </section>
        )}

        {/* NOTIFICATIONS */}
        {page === 'notifications' && (
          <section className="panel">
            <div className="panel-head">
              <div>
                <h3>Notifications</h3>
                <p>Emergency alerts and request updates.</p>
              </div>
            </div>

            {notifications.length === 0 ? (
              <Empty
                title="You're all caught up"
                text="New emergency and request notifications will appear here."
              />
            ) : (
              <div className="notification-list">
                {notifications.map(n => (
                  <button
                    className={`notification ${n.is_read ? '' : 'unread'}`}
                    key={n.id}
                    onClick={() => markRead(n.id)}
                  >
                    <span className="notification-icon">
                      <Bell size={18} />
                    </span>

                    <span>
                      <b>{n.title}</b>
                      <small>{n.message}</small>
                      <time>{fmt(n.created_at)}</time>
                    </span>

                    {!n.is_read && <i className="dot" />}
                  </button>
                ))}
              </div>
            )}
          </section>
        )}

        {/* MY PROFILE */}
        {page === 'profile' && (
          <section className="panel form-panel">
            <div className="panel-head">
              <div>
                <h3>My profile</h3>
                <p>Keep your information current so donors and requesters can contact you.</p>
              </div>
            </div>

            <form className="form-grid" onSubmit={saveProfile}>

              <Field label="Full name" required>
                <input
                  type="text"
                  required
                  maxLength={100}
                  autoComplete="name"
                  value={profileForm.full_name}
                  onChange={e => setProfileForm({
                    ...profileForm,
                    full_name: e.target.value
                  })}
                  placeholder="Enter your full name"
                />
              </Field>

              <Field label="Contact number" required>
                <input
                  type="tel"
                  required
                  inputMode="tel"
                  autoComplete="tel"
                  maxLength={20}
                  value={profileForm.phone}
                  onChange={e => setProfileForm({
                    ...profileForm,
                    phone: e.target.value
                  })}
                  placeholder="e.g. +8801XXXXXXXXX"
                />
              </Field>

              <Field label="Blood group" required>
                <select
                  required
                  value={profileForm.blood_group}
                  onChange={e => setProfileForm({
                    ...profileForm,
                    blood_group: e.target.value
                  })}
                >
                  <option value="">Select blood group</option>
                  {GROUPS.map(g => <option key={g}>{g}</option>)}
                </select>
              </Field>

              <Field label="City / area">
                <input
                  value={profileForm.city}
                  onChange={e => setProfileForm({
                    ...profileForm,
                    city: e.target.value
                  })}
                />
              </Field>

              <Field label="Address" wide>
                <input
                  value={profileForm.address}
                  onChange={e => setProfileForm({
                    ...profileForm,
                    address: e.target.value
                  })}
                />
              </Field>

              <Field label="Last donation date">
                <input
                  type="date"
                  value={profileForm.last_donation_date || ''}
                  onChange={e => setProfileForm({
                    ...profileForm,
                    last_donation_date: e.target.value
                  })}
                />
              </Field>

              <div className="field">
                <span>Location coordinates</span>

                <div className="coordinate-row">
                  <input
                    placeholder="Latitude"
                    value={profileForm.latitude ?? ''}
                    onChange={e => setProfileForm({
                      ...profileForm,
                      latitude: e.target.value
                    })}
                  />

                  <input
                    placeholder="Longitude"
                    value={profileForm.longitude ?? ''}
                    onChange={e => setProfileForm({
                      ...profileForm,
                      longitude: e.target.value
                    })}
                  />

                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={locateMe}
                  >
                    <MapPin size={16} /> Locate
                  </button>
                </div>
              </div>

              <label className="emergency-check wide">
                <input
                  type="checkbox"
                  checked={!!profileForm.available}
                  onChange={e => setProfileForm({
                    ...profileForm,
                    available: e.target.checked
                  })}
                />

                <span>
                  <b>Available to donate</b>
                  <small>
                    Allow your profile to be considered for nearby emergency alerts.
                  </small>
                </span>
              </label>

              <div className="wide form-actions">
                <button className="btn btn-primary" disabled={loading}>
                  {loading ? 'Saving…' : 'Save profile'}
                </button>
              </div>
            </form>
          </section>
        )}

      </main>
    </div>
  );
}

// AUTH SCREEN
function AuthScreen({
  mode, setMode, auth, setAuth,
  signIn, signUp, loading, notice
}) {
  return (
    <div className="auth-page">

      <div className="auth-art">
        <div className="brand brand-light">
          <span className="brand-mark">
            <Droplet fill="currentColor" />
          </span>
          <div>
            <b>RED HOPE</b>
            <small>Blood Donators Network</small>
          </div>
        </div>

        <div className="auth-message">
          <span className="eyebrow light">GIVE BLOOD. GIVE HOPE.</span>
          <h1>A little of you<br />can mean <i>everything.</i></h1>

          <p>
            One community. One account, two ways to save lives —
            donate blood or request it when someone needs help.
          </p>

          <div className="auth-points">
            <span><CheckCircle2 /> Connect with blood donors</span>
            <span><CheckCircle2 /> Get emergency blood alerts</span>
            <span><CheckCircle2 /> Track your life-saving impact</span>
          </div>
        </div>

        <div className="auth-footer">
          RED HOPE · COMMUNITY POWERED
        </div>
      </div>

      <div className="auth-form-side">
        <form
          className="auth-card"
          onSubmit={mode === 'login' ? signIn : signUp}
        >
          <div className="mobile-brand">
            <Droplet fill="currentColor" /> RED HOPE
          </div>

          <span className="eyebrow">WELCOME TO RED HOPE</span>

          <h2>
            {mode === 'login' ? 'Welcome back' : 'Create your account'}
          </h2>

          <p>
            {mode === 'login'
              ? 'Log in to continue to your dashboard.'
              : 'Use one account for both donating and requesting blood.'}
          </p>

          {mode === 'signup' && (
            <Field label="Full name" required>
              <input
                required
                maxLength={100}
                value={auth.name}
                onChange={e => setAuth({
                  ...auth,
                  name: e.target.value
                })}
                placeholder="Your full name"
              />
            </Field>
          )}

          <Field label="Email address" required>
            <input
              type="email"
              required
              value={auth.email}
              onChange={e => setAuth({
                ...auth,
                email: e.target.value
              })}
              placeholder="you@example.com"
            />
          </Field>

          <Field label="Password" required>
            <input
              type="password"
              minLength="6"
              required
              value={auth.password}
              onChange={e => setAuth({
                ...auth,
                password: e.target.value
              })}
              placeholder="At least 6 characters"
            />
          </Field>

          {notice && <div className="inline-notice">{notice}</div>}

          <button
            className="btn btn-primary auth-submit"
            disabled={loading}
          >
            {loading
              ? 'Please wait…'
              : mode === 'login'
                ? 'Log in'
                : 'Create account'}
          </button>

          <div className="auth-switch">
            {mode === 'login'
              ? "Don't have an account?"
              : 'Already registered?'}

            <button
              type="button"
              onClick={() => setMode(
                mode === 'login' ? 'signup' : 'login'
              )}
            >
              {mode === 'login' ? 'Sign up' : 'Log in'}
            </button>
          </div>

          <small className="auth-terms">
            By continuing, you agree to use Red Hope responsibly.
            Never share or publish another person's medical details without permission.
          </small>
        </form>
      </div>
    </div>
  );
}

// SETUP SCREEN
function SetupScreen() {
  return (
    <div className="setup-page">
      <div className="setup-card">

        <div className="brand">
          <span className="brand-mark">
            <Droplet fill="currentColor" />
          </span>
          <div>
            <b>RED HOPE</b>
            <small>Blood Donators Network</small>
          </div>
        </div>

        <h1>Connect your Supabase project</h1>

        <p>
          The application is ready. Add your Supabase project URL
          and public anon/publishable key to configure the backend.
        </p>

        <ol>
          <li>
            Create a project at
            <a href="https://supabase.com" target="_blank" rel="noreferrer">
              supabase.com
            </a>.
          </li>
          <li>Run <code>supabase/schema.sql</code> in the Supabase SQL Editor.</li>
          <li>
            Copy <code>.env.example</code> to <code>.env</code> and
            fill in your project URL and anon key.
          </li>
          <li>Run <code>npm install</code>, then <code>npm run dev</code>.</li>
        </ol>

        <div className="setup-note">
          <ShieldAlert size={18} />
          Never put your Supabase service_role key in frontend code.
        </div>
      </div>
    </div>
  );
}

// REUSABLE COMPONENTS
function Field({ label, required, wide, children }) {
  return (
    <label className={`field ${wide ? 'wide' : ''}`}>
      <span>{label}{required ? ' *' : ''}</span>
      {children}
    </label>
  );
}

function Stat({ icon: Icon, label, value }) {
  return (
    <div className="stat-card">
      <span className="stat-icon"><Icon size={19} /></span>
      <div>
        <b>{value}</b>
        <small>{label}</small>
      </div>
    </div>
  );
}

function Empty({ title, text }) {
  return (
    <div className="empty">
      <span><Droplet size={23} /></span>
      <b>{title}</b>
      <p>{text}</p>
    </div>
  );
}

function RequestList({ items, currentUser, accept, loading }) {
  if (!items.length) {
    return (
      <Empty
        title="No matching blood requests"
        text="Try another blood group or location, or check back later."
      />
    );
  }

  return (
    <div className="request-list">
      {items.map(r => (
        <article className="request-card" key={r.id}>

          <div className="blood-badge">{r.blood_group}</div>

          <div className="request-main">
            <div className="request-title">
              <b>{r.patient_name}</b>

              {r.is_emergency && (
                <span className="status emergency">
                  <ShieldAlert size={12} /> Emergency
                </span>
              )}
            </div>

            <p>
              <MapPin size={14} />
              {r.hospital_name} · {r.city}
            </p>

            <div className="request-meta">
              <span><Droplet size={13} />{r.units} unit(s)</span>
              <span><Clock size={13} />{fmt(r.required_at)}</span>
            </div>

            <small>
              Requested by {r.requester?.full_name || 'Red Hope user'}
            </small>
          </div>

          <div className="request-action">
            {r.status === 'pending' ? (
              <button
                className="btn btn-primary btn-small"
                disabled={loading || r.requester_id === currentUser}
                onClick={() => accept(r.id)}
              >
                <HeartHandshake size={15} /> Accept
              </button>
            ) : (
              <span className={`status ${
                r.status === 'completed' ? 'complete' : 'accepted'
              }`}>
                {r.status.replace('_', ' ')}
              </span>
            )}
          </div>

        </article>
      ))}
    </div>
  );
}

function RequestTable({
  items, own, accepted, onConfirm, loading
}) {
  if (!items.length) {
    return (
      <Empty
        title="Nothing here yet"
        text="Your blood requests and accepted requests will appear here."
      />
    );
  }

  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Patient / request</th>
            <th>Blood</th>
            <th>Location</th>
            <th>Status</th>
            <th>Donor / action</th>
          </tr>
        </thead>

        <tbody>
          {items.map(r => (
            <tr key={r.id}>
              <td>
                <b>{r.patient_name}</b>
                <small>{r.hospital_name}</small>
              </td>

              <td>{r.blood_group} · {r.units}</td>

              <td>{r.city || r.address}</td>

              <td>
                <span className={`status ${
                  r.status === 'completed'
                    ? 'complete'
                    : r.status === 'accepted'
                      ? 'accepted'
                      : 'pending'
                }`}>
                  {r.status}
                </span>
              </td>

              <td>
                {r.status === 'accepted' ? (
                  own ? (
                    <>
                      <b>{r.donor?.full_name || 'Donor'}</b>
                      <small>
                        {r.donor?.phone || 'Contact shared after acceptance'}
                      </small>

                      <button
                        className="btn btn-primary btn-small"
                        disabled={loading}
                        onClick={() => onConfirm(r.id)}
                      >
                        <Check size={14} /> Confirm received
                      </button>
                    </>
                  ) : (
                    <>
                      <b>{r.requester?.full_name || 'Requester'}</b>
                      <small>{r.requester?.phone || ''}</small>
                    </>
                  )
                ) : r.status === 'completed'
                  ? 'Donation confirmed'
                  : 'Waiting for donor'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
