import React from 'react';

export default function Dashboard({ user }) {
  return (
    <div className="card">
      <h2>Welcome</h2>
      {user ? (
        <div>
          <p>You are signed in as <strong>{user.email}</strong></p>
          <p>Name: {user.name}</p>
        </div>
      ) : (
        <div>
          <p>You are not signed in. Use the top-right links to sign up or log in.</p>
        </div>
      )}
    </div>
  );
}
