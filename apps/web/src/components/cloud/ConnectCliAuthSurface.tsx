import { currentTranslator } from "~/i18n/I18nProvider";

import { useT } from "~/i18n/I18nProvider";
import { useAuth, useClerk } from "@clerk/react";
import { readConnectAuthorizeRequest } from "@t3tools/shared/connectAuth";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import {
  buildConnectCliClerkAuthorizeUrl,
  connectCliSignInRedirectUrl,
} from "../../cloud/connectCliAuth";
import { isElectron } from "../../env";
import { StandalonePage, StandalonePageHeader } from "../ui/standalone-page";
import { resolveClerkSignInProps } from "../clerk/authRedirect";
import { retryClerkLoad, useClerkLoadFailed } from "../clerk/clerkLoadFailure";
import { Button } from "../ui/button";

const invalidLinkMessage = {
  context: "Authorization request",
  title: currentTranslator()("shellDevice.connectCliInvalidTitle"),
  description: currentTranslator()("shellDevice.connectCliInvalidDescription"),
} as const;

export function ConnectCliAuthorizeSurface() {
  const t = useT();
  const [request] = useState(() => readConnectAuthorizeRequest(new URL(window.location.href)));
  const clerk = useClerk();
  const { isLoaded, isSignedIn } = useAuth();
  const loadFailed = useClerkLoadFailed();
  const signInOpened = useRef(false);
  const redirecting = useRef(false);

  const openSignIn = () => {
    if (!request) {
      return;
    }
    clerk.openSignIn(
      resolveClerkSignInProps(
        connectCliSignInRedirectUrl(request, window.location.href),
        isElectron,
      ),
    );
  };
  const openSignInOnLoad = useEffectEvent(openSignIn);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- opens Clerk sign-in or navigates the window to the authorize URL once Clerk has loaded
  useEffect(() => {
    if (!request || !isLoaded || redirecting.current) {
      return;
    }
    if (!isSignedIn) {
      if (!signInOpened.current) {
        signInOpened.current = true;
        openSignInOnLoad();
      }
      return;
    }
    const authorizeUrl = buildConnectCliClerkAuthorizeUrl(request);
    if (!authorizeUrl) {
      return;
    }
    redirecting.current = true;
    window.location.assign(authorizeUrl);
  }, [isLoaded, isSignedIn, request]);

  if (!request) {
    return (
      <StandalonePage>
        <StandalonePageHeader {...invalidLinkMessage} />
      </StandalonePage>
    );
  }

  return (
    <StandalonePage>
      <StandalonePageHeader
        context="Browser authorization"
        title={currentTranslator()("shellDevice.connectCliConnectingTitle")}
        description={
          isSignedIn
            ? t("shellDevice.connectCliRedirecting")
            : t("shellDevice.connectCliSignInToContinue")
        }
      />
      {loadFailed ? (
        <div className="mt-6">
          <Button type="button" onClick={retryClerkLoad}>
            {currentTranslator()("settingsC.authRetrySignIn")}
          </Button>
        </div>
      ) : isLoaded && !isSignedIn ? (
        <div className="mt-6">
          <Button type="button" onClick={openSignIn}>
            {t("shellDevice.connectCliSignIn")}
          </Button>
        </div>
      ) : null}
    </StandalonePage>
  );
}
