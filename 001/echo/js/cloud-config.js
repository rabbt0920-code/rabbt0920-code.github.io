/* 雲端存檔設定。把 Firebase 網頁應用程式的三個值填進來，主選單就會出現 Google 登入按鈕；留空就只存在這台裝置。
   這三個值本來就會公開在網頁裡，不是密碼；真正保護存檔的是 Firestore 規則（見 firestore.rules）。 */
window.CLOUD = { apiKey: 'AIzaSyD6KRQNZi1DX5ka1rvJOgHoCuTuneBQzaI', authDomain: 'echo-pact.firebaseapp.com', projectId: 'echo-pact' };
