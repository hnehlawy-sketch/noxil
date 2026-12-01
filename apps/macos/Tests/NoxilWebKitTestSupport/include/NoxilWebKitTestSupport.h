#ifndef NOXIL_WEBKIT_TEST_SUPPORT_H
#define NOXIL_WEBKIT_TEST_SUPPORT_H

#import <WebKit/WebKit.h>

BOOL NoxilWebKitTestSupportDidSuppressScreenTime(WKWebView * _Nonnull webView);

// Install only while the serialized permission boundary test owns the fixture.
BOOL NoxilInstallSpeechAuthorizationFixture(void);
int NoxilSpeechAuthorizationRequestCount(void);
void NoxilRestoreSpeechAuthorizationFixture(void);

#endif
