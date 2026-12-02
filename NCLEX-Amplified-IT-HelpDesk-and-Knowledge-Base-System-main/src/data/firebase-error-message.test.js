import assert from 'node:assert/strict';
import test from 'node:test';
import { firebaseErrorMessage } from '../firebase.js';

test('translates Firebase permission errors into a friendly student-facing message', () => {
  assert.equal(
    firebaseErrorMessage({ code: 'permission-denied', message: 'Missing or insufficient permissions.' }),
    'Your account does not have permission to complete this action. Please sign in again or contact support.'
  );

  assert.equal(
    firebaseErrorMessage({ code: 'storage/unauthorized', message: 'User is not authorized to perform this operation.' }),
    'Your account does not have permission to upload this image. Please sign in again or contact support.'
  );
});
