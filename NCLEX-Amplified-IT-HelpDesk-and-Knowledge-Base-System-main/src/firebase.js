import { initializeApp } from 'firebase/app';
import { createUserWithEmailAndPassword, deleteUser, getAuth, sendEmailVerification, sendPasswordResetEmail, signInWithEmailAndPassword, signOut, updatePassword, updateProfile, verifyBeforeUpdateEmail } from 'firebase/auth';
import { addDoc, collection, deleteDoc, doc, getDoc, getDocs, getFirestore, onSnapshot, query, runTransaction, serverTimestamp, setDoc, Timestamp, updateDoc, where, writeBatch } from 'firebase/firestore';
import { deleteObject, getDownloadURL, getStorage, ref, uploadBytes } from 'firebase/storage';

const env = typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env : {};

const config = {
  apiKey: env.VITE_FIREBASE_API_KEY || '',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || '',
  projectId: env.VITE_FIREBASE_PROJECT_ID || '',
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || '',
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
  appId: env.VITE_FIREBASE_APP_ID || ''
};

export const firebaseConfigured = Object.values(config).every(Boolean);
export const firebaseApp = firebaseConfigured ? initializeApp(config) : null;
export const auth = firebaseApp ? getAuth(firebaseApp) : null;
export const db = firebaseApp ? getFirestore(firebaseApp) : null;
const storage = firebaseApp && config.storageBucket ? getStorage(firebaseApp) : null;

export const firebaseLogin = async (email, password) => {
  if (!auth) throw new Error('Firebase is not configured.');
  const result = await signInWithEmailAndPassword(auth, email, password);
  const profileRef = doc(db, 'students', result.user.uid);
  const profile = await getDoc(profileRef);
  const admin = await getDoc(doc(db, 'admins', result.user.uid));
  if (admin.exists()) return { role: 'admin', name: profile.data()?.name || result.user.displayName || 'Administrator', email: result.user.email, verified: result.user.emailVerified };
  if (!profile.exists()) {
    await signOut(auth);
    throw new Error('This student account has no active profile. Contact an administrator.');
  }
  if (profile.exists() && profile.data().active === false) {
    await signOut(auth);
    throw new Error('This student account is deactivated. Contact an administrator.');
  }
  if (!result.user.emailVerified) {
    await signOut(auth);
    throw new Error('Please verify your email address before signing in.');
  }
  const student = profile.data() || {};
  const authProfile = {
    email: result.user.email,
    verified: result.user.emailVerified,
    ...(result.user.displayName ? { name: result.user.displayName } : {})
  };
  const changed = Object.entries(authProfile).some(([key, value]) => student[key] !== value);
  if (profile.exists() && changed) {
    await updateDoc(profileRef, { ...authProfile, updatedAt: serverTimestamp() });
  }
  return {
    role: 'student',
    name: authProfile.name || student.name || result.user.email.split('@')[0],
    email: result.user.email,
    verified: result.user.emailVerified,
    phone: student.phone || '',
    address: student.address || ''
  };
};

export const firebaseRegister = async (name, email, password) => {
  if (!auth || !db) throw new Error('Firebase is not configured.');

  let result;
  let resent = false;
  try {
    result = await createUserWithEmailAndPassword(auth, email, password);
  } catch (error) {
    if (error.code !== 'auth/email-already-in-use') throw error;
    result = await signInWithEmailAndPassword(auth, email, password);
    if (result.user.emailVerified) {
      await signOut(auth);
      throw error;
    }
    resent = true;
  }

  const user = result.user;
  const profileRef = doc(db, 'students', user.uid);
  try {
    const profile = await getDoc(profileRef);
    const studentName = user.displayName || profile.data()?.name || name;
    if (!user.displayName) await updateProfile(user, { displayName: studentName });

    const profileValues = {
      name: studentName,
      email: user.email,
      verified: user.emailVerified,
      updatedAt: serverTimestamp()
    };
    if (profile.exists()) {
      await updateDoc(profileRef, profileValues);
    } else {
      await setDoc(profileRef, {
        ...profileValues,
        active: true,
        createdAt: serverTimestamp()
      });
    }
  } catch (error) {
    await signOut(auth).catch(() => {});
    const profileError = new Error(
      'Your Firebase account was created, but its student profile could not be saved. Check the deployed Firestore rules and Firebase project, then submit registration again with the same email and password to finish setup.'
    );
    profileError.code = 'auth/student-profile-write-failed';
    profileError.cause = error;
    throw profileError;
  }

  try {
    await sendEmailVerification(user);
  } catch (error) {
    await signOut(auth).catch(() => {});
    const verificationError = new Error(
      'Your account and student profile were created, but the verification email could not be sent. Submit registration again with the same email and password to retry.'
    );
    verificationError.code = 'auth/verification-email-failed';
    verificationError.cause = error;
    throw verificationError;
  }

  await signOut(auth);
  return { resent };
};

const requireCurrentUser = async () => {
  if (!auth || !db) throw new Error('Firebase is not configured.');
  await auth.authStateReady();
  if (!auth.currentUser) throw new Error('Your session has expired. Please sign in again.');
  return auth.currentUser;
};

const logTicketSubmissionFailure = (stage, error) => {
  console.error('[ticket-submission]', {
    stage,
    code: error?.code || 'unknown',
    projectId: config.projectId || 'not-configured'
  });
};

export const firebaseSaveStudentProfile = async ({ name, phone, address }) => {
  const user = await requireCurrentUser();
  await updateProfile(user, { displayName: name });
  await updateDoc(doc(db, 'students', user.uid), {
    name,
    email: user.email,
    phone,
    address,
    updatedAt: serverTimestamp()
  });
};

export const firebaseRequestEmailChange = async (email) => {
  const user = await requireCurrentUser();
  await verifyBeforeUpdateEmail(user, email, {
    url: window.location.origin,
    handleCodeInApp: false
  });
};

export const firebaseSyncStudentProfile = async () => {
  const user = await requireCurrentUser();
  await user.reload();
  const currentUser = auth.currentUser;
  const profileRef = doc(db, 'students', currentUser.uid);
  const snapshot = await getDoc(profileRef);
  if (!snapshot.exists()) throw new Error('Your student profile could not be found.');

  const student = snapshot.data();
  const authProfile = {
    email: currentUser.email,
    verified: currentUser.emailVerified,
    ...(currentUser.displayName ? { name: currentUser.displayName } : {})
  };
  const changed = Object.entries(authProfile).some(([key, value]) => student[key] !== value);
  if (changed) {
    await updateDoc(profileRef, { ...authProfile, updatedAt: serverTimestamp() });
  }

  return { id: snapshot.id, ...student, ...authProfile };
};

export const firebaseResetPassword = async (email) => {
  if (!auth) throw new Error('Firebase is not configured.');
  await sendPasswordResetEmail(auth, email);
};

export const firebaseChangePassword = async (password) => {
  if (!auth?.currentUser) throw new Error('Your session has expired. Please sign in again.');
  await updatePassword(auth.currentUser, password);
};

export const firebaseLogout = () => auth ? signOut(auth) : Promise.resolve();

export const firebaseListStudents = async () => {
  if (!db) return [];
  const snapshot = await getDocs(collection(db, 'students'));
  return snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data(), createdAt: entry.data().createdAt?.toDate?.()?.toISOString() || entry.data().createdAt }));
};

export const firebaseSubscribeStudents = (onChange, onError) => {
  if (!db) throw new Error('Firebase is not configured.');
  return onSnapshot(collection(db, 'students'), (snapshot) => {
    onChange(snapshot.docs.map((entry) => ({
      id: entry.id,
      ...entry.data(),
      createdAt: entry.data().createdAt?.toDate?.()?.toISOString() || entry.data().createdAt,
      updatedAt: entry.data().updatedAt?.toDate?.()?.toISOString() || entry.data().updatedAt
    })));
  }, onError);
};

export const firebaseSetStudentActive = async (uid, active) => {
  if (!db) throw new Error('Firebase is not configured.');
  await updateDoc(doc(db, 'students', uid), { active, updatedAt: serverTimestamp() });
};

export const firebaseDeactivateCurrentStudent = async () => {
  const user = await requireCurrentUser();
  await firebaseSetStudentActive(user.uid, false);
};

export const firebaseDeleteCurrentStudentAccount = async () => {
  if (!db) throw new Error('Firebase is not configured.');
  const user = await requireCurrentUser();
  const idToken = await user.getIdToken();
  const uid = user.uid;

  await deleteUser(user);

  try {
    const response = await fetch(
      `https://firestore.googleapis.com/v1/projects/${config.projectId}/databases/(default)/documents/students/${encodeURIComponent(uid)}`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${idToken}` } }
    );
    if (!response.ok) {
      const cleanupError = new Error('Your sign-in was deleted, but your Firestore profile could not be removed. Contact an administrator to complete cleanup.');
      cleanupError.code = 'auth/student-profile-cleanup-failed';
      throw cleanupError;
    }
  } catch (error) {
    if (error.code === 'auth/student-profile-cleanup-failed') throw error;
    const cleanupError = new Error('Your sign-in was deleted, but your Firestore profile could not be removed. Contact an administrator to complete cleanup.');
    cleanupError.code = 'auth/student-profile-cleanup-failed';
    cleanupError.cause = error;
    throw cleanupError;
  }
};

export const firebaseDeleteStudentProfile = async (uid) => {
  if (!db) throw new Error('Firebase is not configured.');
  const batch = writeBatch(db);
  batch.delete(doc(db, 'students', uid));
  batch.set(doc(db, 'deletedStudentAccounts', uid), { deletedAt: serverTimestamp() });
  await batch.commit();
};

const CONTENT_COLLECTIONS = { articles: 'articles', faqs: 'faqs', announcements: 'announcements' };
const timestampValue = (value) => value?.toDate?.()?.toISOString?.() || value || null;
const contentRecord = (entry) => ({ id: entry.id, ...entry.data(), createdAt: timestampValue(entry.data().createdAt), updatedAt: timestampValue(entry.data().updatedAt), publishedAt: timestampValue(entry.data().publishedAt), expirationDate: timestampValue(entry.data().expirationDate) });

export const firebaseListContent = async (type, publicOnly = false) => {
  if (!db || !CONTENT_COLLECTIONS[type]) throw new Error('Firebase content service is not configured.');
  const source = collection(db, CONTENT_COLLECTIONS[type]);
  const records = await getDocs(publicOnly ? (type === 'announcements' ? query(source, where('published', '==', true), where('archived', '==', false), where('publishedAt', '<=', Timestamp.now())) : query(source, where('published', '==', true), where('archived', '==', false))) : source);
  return records.docs.map(contentRecord);
};

const firestoreContentValues = (type, values) => type === 'announcements' ? { ...values, publishedAt: values.publishedAt ? Timestamp.fromDate(new Date(values.publishedAt)) : null, expirationDate: values.expirationDate ? Timestamp.fromDate(new Date(values.expirationDate)) : null } : values;

export const firebaseCreateContent = async (type, values) => {
  if (!db || !CONTENT_COLLECTIONS[type]) throw new Error('Firebase content service is not configured.');
  const reference = await addDoc(collection(db, CONTENT_COLLECTIONS[type]), { ...firestoreContentValues(type, values), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  return reference.id;
};

export const firebaseUpdateContent = async (type, id, values) => {
  if (!db || !CONTENT_COLLECTIONS[type]) throw new Error('Firebase content service is not configured.');
  await updateDoc(doc(db, CONTENT_COLLECTIONS[type], id), { ...firestoreContentValues(type, values), updatedAt: serverTimestamp() });
};

export const firebaseDeleteContent = async (type, id) => {
  if (!db || !CONTENT_COLLECTIONS[type]) throw new Error('Firebase content service is not configured.');
  await deleteDoc(doc(db, CONTENT_COLLECTIONS[type], id));
};

const asIsoString = (value) => value?.toDate?.()?.toISOString?.() || value || null;
const ticketRecord = (entry) => {
  const value = entry.data();
  return {
    id: value.id || entry.id,
    ...value,
    createdAt: asIsoString(value.createdAt),
    updatedAt: asIsoString(value.updatedAt),
    statusHistory: (value.statusHistory || []).map((item) => ({
      ...item,
      changedAt: asIsoString(item.changedAt)
    }))
  };
};
const ticketMessageRecord = (entry) => ({
  id: entry.id,
  ...entry.data(),
  createdAt: asIsoString(entry.data().createdAt)
});
const notificationRecord = (entry) => ({
  id: entry.id,
  ...entry.data(),
  date: asIsoString(entry.data().date)
});
const uniqueEventId = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;

export const firebaseSubscribeTicketData = (session, { onTickets, onMessages, onNotifications, onError }) => {
  if (!db || !auth) throw new Error('Firebase ticket service is not configured.');
  let active = true;
  const unsubscribers = [];
  const messageUnsubscribers = new Map();
  const messagesByTicket = new Map();
  auth.authStateReady().then(() => {
    if (!active) return;
    const user = auth.currentUser;
    if (!user) {
      onError(new Error('Your session has expired. Please sign in again.'));
      return;
    }

    const ticketsRef = collection(db, 'tickets');
    const ticketQuery = session.role === 'admin'
      ? ticketsRef
      : query(ticketsRef, where('owner', '==', user.email));
    const unsubscribeTickets = onSnapshot(ticketQuery, (snapshot) => {
      const tickets = snapshot.docs.map(ticketRecord);

      const ticketIds = new Set(tickets.map((ticket) => ticket.id));
      for (const [ticketId, unsubscribe] of messageUnsubscribers) {
        if (!ticketIds.has(ticketId)) {
          unsubscribe();
          messageUnsubscribers.delete(ticketId);
          messagesByTicket.delete(ticketId);
        }
      }
      for (const ticketId of ticketIds) {
        if (messageUnsubscribers.has(ticketId)) continue;
        const messagesQuery = query(
          collection(db, 'ticketMessages'),
          where('ticketId', '==', ticketId)
        );
        const unsubscribe = onSnapshot(messagesQuery, (messageSnapshot) => {
          if (!active) return;
          messagesByTicket.set(ticketId, messageSnapshot.docs.map(ticketMessageRecord));
          onMessages([...messagesByTicket.values()].flat().sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt)));
        }, (error) => {
          onError(error);
        });
        messageUnsubscribers.set(ticketId, unsubscribe);
      }
      onMessages([...messagesByTicket.values()].flat().sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt)));
      Promise.all(tickets.map(hydrateTicketAttachments)).then((hydrated) => {
        if (active) onTickets(hydrated);
      }).catch(onError);
    }, (error) => {
      onError(error);
    });
    const notificationsQuery = session.role === 'admin'
      ? query(collection(db, 'notifications'), where('owner', '==', 'admin'))
      : query(collection(db, 'notifications'), where('owner', '==', user.email));
    const unsubscribeNotifications = onSnapshot(notificationsQuery, (snapshot) => {
      onNotifications(snapshot.docs.map(notificationRecord).sort((a, b) => new Date(b.date) - new Date(a.date)));
    }, (error) => {
      onError(error);
    });
    unsubscribers.push(unsubscribeTickets, unsubscribeNotifications);
  }).catch(onError);

  return () => {
    active = false;
    unsubscribers.forEach((unsubscribe) => unsubscribe());
    messageUnsubscribers.forEach((unsubscribe) => unsubscribe());
  };
};

const uploadTicketAttachments = async (ticketId, attachments) => {
  if (!attachments?.length) return [];
  const user = await requireCurrentUser();
  if (!storage) throw new Error('Firebase Storage is not configured, so ticket attachments cannot be uploaded.');

  return Promise.all(attachments.map(async (attachment, index) => {
    const response = await fetch(attachment.dataUrl);
    const blob = await response.blob();
    const safeName = attachment.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const path = `ticketAttachments/${user.uid}/${ticketId}/${index}-${safeName}`;
    const storageReference = ref(storage, path);
    await uploadBytes(storageReference, blob, { contentType: attachment.type });
    return {
      name: attachment.name,
      type: attachment.type,
      size: attachment.size,
      path
    };
  }));
};

const hydrateTicketAttachments = async (ticket) => {
  const attachments = ticket.attachments?.length ? ticket.attachments : ticket.attachment ? [ticket.attachment] : [];
  if (!storage || !attachments.length) return ticket;
  const resolved = await Promise.all(attachments.map(async (attachment) => {
    if (!attachment.path) return attachment;
    try {
      return { ...attachment, url: await getDownloadURL(ref(storage, attachment.path)) };
    } catch {
      return attachment;
    }
  }));
  return { ...ticket, attachments: resolved, attachment: resolved[0] || null };
};

export const firebaseCreateTicket = async (values) => {
  let user;
  try {
    user = await requireCurrentUser();
  } catch (error) {
    logTicketSubmissionFailure('auth-session', error);
    throw error;
  }
  if (!user.emailVerified) {
    const error = new Error('Verify your email address before submitting a support ticket.');
    error.code = 'ticket/email-not-verified';
    logTicketSubmissionFailure('auth-verification', error);
    throw error;
  }
  let studentSnapshot;
  try {
    studentSnapshot = await getDoc(doc(db, 'students', user.uid));
  } catch (error) {
    logTicketSubmissionFailure('student-profile-read', error);
    throw error;
  }
  if (!studentSnapshot.exists() || studentSnapshot.data().active !== true) {
    const error = new Error('Your active student profile could not be verified. Please sign in again or contact an administrator.');
    error.code = 'ticket/student-profile-inactive-or-missing';
    logTicketSubmissionFailure('student-profile-validation', error);
    throw error;
  }
  const student = studentSnapshot.data();
  if (student.email !== user.email || !student.name?.trim()) {
    const error = new Error('Your student profile does not match your signed-in account. Please sign in again.');
    error.code = 'ticket/student-profile-mismatch';
    logTicketSubmissionFailure('student-profile-validation', error);
    throw error;
  }
  const generatedId = doc(collection(db, 'tickets')).id;
  const ticketId = `TKT-${generatedId.toUpperCase()}`;
  let attachments;
  try {
    attachments = await uploadTicketAttachments(ticketId, values.attachments || []);
  } catch (error) {
    logTicketSubmissionFailure('storage-attachment-upload', error);
    throw error;
  }
  const now = new Date().toISOString();
  const ticket = {
    ...values,
    id: ticketId,
    ownerUid: user.uid,
    owner: user.email,
    ownerName: student.name,
    attachment: attachments[0] || null,
    attachments,
    status: 'Pending',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    manuallyArchived: false,
    statusHistory: [{ from: null, to: 'Pending', changedAt: now, changedBy: student.name }]
  };
  try {
    await setDoc(doc(db, 'tickets', ticketId), ticket);
  } catch (error) {
    logTicketSubmissionFailure('firestore-ticket-create', error);
    throw error;
  }
  return { ...ticket, createdAt: now, updatedAt: now };
};

const ticketNotification = (ticket, title, message, eventId) => ({
  id: `ticket-${ticket.id}-${eventId}`,
  owner: ticket.owner,
  title,
  message: `${ticket.id}: ${ticket.subject}. ${message}`,
  date: serverTimestamp(),
  read: false,
  ticketId: ticket.id
});

export const firebaseSendTicketMessage = async (ticket, values) => {
  const user = await requireCurrentUser();
  const ticketRef = doc(db, 'tickets', ticket.id);
  const messageRef = doc(collection(db, 'ticketMessages'));
  const now = new Date().toISOString();
  const message = {
    id: messageRef.id,
    ticketId: ticket.id,
    author: values.author,
    owner: user.email,
    isSupport: values.isSupport,
    body: values.body,
    createdAt: serverTimestamp()
  };

  await runTransaction(db, async (transaction) => {
    const current = await transaction.get(ticketRef);
    if (!current.exists()) throw new Error('This ticket is no longer available.');
    const currentTicket = ticketRecord({ id: ticket.id, data: () => current.data() });
    if (['Resolved', 'Closed'].includes(currentTicket.status)) {
      throw new Error('This conversation is locked. Reopen the ticket before replying.');
    }

    const nextStatus = values.isSupport && currentTicket.status === 'Pending' ? 'In Progress' : currentTicket.status;
    transaction.set(messageRef, message);
    transaction.update(ticketRef, {
      updatedAt: serverTimestamp(),
      ...(nextStatus !== currentTicket.status ? {
        status: nextStatus,
        statusHistory: [...(currentTicket.statusHistory || []), {
          from: currentTicket.status,
          to: nextStatus,
          changedAt: now,
          changedBy: values.author
        }]
      } : {})
    });

    if (values.isSupport) {
      const notificationRef = doc(db, 'notifications', `ticket-${ticket.id}-message-${messageRef.id}`);
      transaction.set(notificationRef, ticketNotification(ticket, 'New support reply', 'An administrator replied to your ticket.', `message-${messageRef.id}`));
      if (nextStatus !== currentTicket.status) {
        const statusRef = doc(db, 'notifications', `ticket-${ticket.id}-status-${messageRef.id}`);
        transaction.set(statusRef, ticketNotification(ticket, 'Ticket status updated', `An administrator changed the status to ${nextStatus}.`, `status-${messageRef.id}`));
      }
    }
  });

  return { ...message, createdAt: now };
};

export const firebaseSetTicketStatus = async (ticket, status, actor) => {
  if (!['Pending', 'In Progress', 'Resolved', 'Closed'].includes(status)) throw new Error('Choose a valid ticket status.');
  const ticketRef = doc(db, 'tickets', ticket.id);
  const now = new Date().toISOString();
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(ticketRef);
    if (!snapshot.exists()) throw new Error('This ticket is no longer available.');
    const current = ticketRecord({ id: ticket.id, data: () => snapshot.data() });
    if (current.status === status) return;
    const eventId = uniqueEventId();
    transaction.update(ticketRef, {
      status,
      updatedAt: serverTimestamp(),
      statusHistory: [...(current.statusHistory || []), { from: current.status, to: status, changedAt: now, changedBy: actor }]
    });
    const reference = doc(db, 'notifications', `ticket-${ticket.id}-status-${eventId}`);
    transaction.set(reference, ticketNotification(ticket, `${ticket.id} status updated`, `An administrator changed the status to ${status}.`, `status-${eventId}`));
  });
};

export const firebaseSetTicketArchived = async (ticket, archived) => {
  const ticketRef = doc(db, 'tickets', ticket.id);
  const now = new Date().toISOString();
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(ticketRef);
    if (!snapshot.exists()) throw new Error('This ticket is no longer available.');
    const current = { ...snapshot.data(), id: ticket.id };
    if ((current.manuallyArchived === true) === archived) return;
    transaction.update(ticketRef, { manuallyArchived: archived, updatedAt: serverTimestamp() });
    if (archived) {
      const eventId = uniqueEventId();
      const reference = doc(db, 'notifications', `ticket-${ticket.id}-archive-${eventId}`);
      transaction.set(reference, ticketNotification(current, 'Ticket archived', 'An administrator archived your ticket.', `archive-${eventId}`));
    }
  });
  return now;
};

export const firebaseHideTicketForStudent = async (ticketId) => {
  await updateDoc(doc(db, 'tickets', ticketId), { studentHidden: true });
};

export const firebaseDeleteTicket = async (ticket) => {
  const messages = await getDocs(query(collection(db, 'ticketMessages'), where('ticketId', '==', ticket.id)));
  const notifications = await getDocs(query(collection(db, 'notifications'), where('ticketId', '==', ticket.id)));
  const refs = [doc(db, 'tickets', ticket.id), ...messages.docs.map((item) => item.ref), ...notifications.docs.map((item) => item.ref)];
  for (let offset = 0; offset < refs.length; offset += 400) {
    const batch = writeBatch(db);
    refs.slice(offset, offset + 400).forEach((reference) => batch.delete(reference));
    await batch.commit();
  }
  if (storage) {
    const attachments = ticket.attachments?.length ? ticket.attachments : ticket.attachment ? [ticket.attachment] : [];
    await Promise.all(attachments.filter((item) => item.path).map((item) => deleteObject(ref(storage, item.path)).catch(() => {})));
  }
};

export const firebaseSetNotificationRead = async (id, read) => {
  await updateDoc(doc(db, 'notifications', id), { read });
};

export const firebaseDeleteNotification = async (id) => {
  await deleteDoc(doc(db, 'notifications', id));
};

export const firebaseErrorMessage = (error) => ({
  'auth/invalid-credential': 'The email or password is incorrect.',
  'auth/user-not-found': 'The email or password is incorrect.',
  'auth/wrong-password': 'The email or password is incorrect.',
  'auth/email-already-in-use': 'An active account already uses this email.',
  'auth/invalid-email': 'Enter a valid email address.',
  'auth/weak-password': 'Use a stronger password with at least 8 characters.',
  'auth/requires-recent-login': 'For your security, sign out and sign back in before trying to delete your account.',
  'auth/student-profile-cleanup-failed': error?.message,
  'auth/student-profile-write-failed': error?.message,
  'auth/verification-email-failed': error?.message,
  'auth/too-many-requests': 'Too many attempts. Please wait and try again.',
  'permission-denied': 'Your account does not have permission to complete this action. Please sign in again or contact support.',
  'storage/unauthorized': 'Your account does not have permission to upload this image. Please sign in again or contact support.',
  'storage/object-not-found': 'The uploaded file could not be found. Please try again.'
}[error?.code] || error?.message || 'Something went wrong. Please try again.');
