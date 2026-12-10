import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { apiRequest } from "../api/client";

vi.mock("../api/client", () => ({ apiRequest: vi.fn() }));
const request = vi.mocked(apiRequest);
const email = "verification-integration@example.test";
const code = "084217";
const unverified = () =>
  Response.json({ code: "EMAIL_NOT_VERIFIED" }, { status: 403 });

function mount(path = "/login") {
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  request.mockReset();
  sessionStorage.clear();
});

describe("verification integration with shared authentication", () => {
  it("recovers an unverified session on reload without presenting a service outage", async () => {
    request.mockResolvedValue(unverified());
    mount("/student/preferences");

    expect(
      await screen.findByText("Verify your email before signing in."),
    ).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Enter or resend verification code" }),
    ).toHaveAttribute("href", "/verify-email");
    expect(
      screen.queryByText("We could not check your session. Please try again."),
    ).not.toBeInTheDocument();
    expect(
      request.mock.calls.some(([url]) => url === "/api/student/preferences"),
    ).toBe(false);

    await userEvent.click(
      screen.getByRole("link", { name: "Enter or resend verification code" }),
    );
    expect(
      await screen.findByRole("heading", {
        name: "Enter verification code",
      }),
    ).toBeVisible();
    expect(
      screen.getByLabelText("Registration email"),
    ).toHaveValue("");
  });

  it("shows the deactivation notice when a suspended organizer refreshes a protected page", async () => {
    request.mockImplementation(async () =>
      Response.json({ code: "ACCOUNT_SUSPENDED" }, { status: 403 }),
    );
    mount("/organizer/");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Your account has been deactivated.",
    );
    expect(
      screen.getByRole("form", { name: "Sign in to Younity" }),
    ).toBeVisible();
    expect(screen.queryByText("Retry session check")).not.toBeInTheDocument();
  });

  it.each(["STUDENT", "ORGANIZER"] as const)(
    "verifies then signs in a %s without treating verification as login or approval",
    async (role) => {
      let verified = false;
      let signedIn = false;
      request.mockImplementation(async (url) => {
        if (url === "/api/auth/me") {
          return signedIn
            ? Response.json({
                id: "verified-user",
                email,
                role,
                status: role === "STUDENT" ? "ACTIVE" : "PENDING",
                organization:
                  role === "STUDENT" ? null : { verificationStatus: "PENDING" },
              })
            : new Response(null, { status: 401 });
        }
        if (url === "/api/auth/login") {
          if (!verified) return unverified();
          signedIn = true;
          return Response.json({});
        }
        if (url === "/api/email-verification/verify-email") {
          verified = true;
          return Response.json({ message: "Email verified successfully." });
        }
        if (url === "/api/auth/resend-verification") {
          return Response.json({
            message:
              "If this address belongs to an account awaiting verification, check your inbox and spam folder.",
          });
        }
        throw new Error(`Unexpected request: ${String(url)}`);
      });

      mount();
      await userEvent.type(
        await screen.findByLabelText("Email Address"),
        email,
      );
      await userEvent.type(
        screen.getByLabelText("Password"),
        "Example-password-2026!",
      );
      await userEvent.click(
        screen.getByRole("button", { name: "Sign In to Younity" }),
      );
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "Verify your email",
      );
      expect(screen.getByLabelText("Password")).toHaveValue("");

      await userEvent.click(
        screen.getByRole("link", { name: "Enter or resend verification code" }),
      );
      expect(
        await screen.findByRole("heading", {
          name: "Enter verification code",
        }),
      ).toBeVisible();
      expect(
        screen.getByLabelText("Registration email"),
      ).toHaveValue(email);
      await userEvent.click(
        screen.getByRole("button", { name: "Resend code" }),
      );
      expect(await screen.findByRole("status")).toHaveTextContent(
        "If this address belongs to an account awaiting verification, check your inbox and spam folder.",
      );
      expect(request).toHaveBeenCalledWith(
        "/api/auth/resend-verification",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ email }),
        }),
      );
      await userEvent.type(screen.getByLabelText("Verification code"), code);
      await userEvent.click(
        screen.getByRole("button", { name: "Verify email" }),
      );
      expect(
        await screen.findByRole("heading", { name: "Email verified" }),
      ).toBeVisible();
      expect(signedIn).toBe(false);
      expect(request).toHaveBeenCalledWith("/api/email-verification/verify-email", expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ email, code }),
      }));

      await userEvent.click(
        screen.getByRole("link", { name: "Go to sign in" }),
      );
      await userEvent.type(
        await screen.findByLabelText("Email Address"),
        email,
      );
      await userEvent.type(
        screen.getByLabelText("Password"),
        "Example-password-2026!",
      );
      await userEvent.click(
        screen.getByRole("button", { name: "Sign In to Younity" }),
      );
      expect(
        await screen.findByRole("heading", {
          name:
            role === "STUDENT"
              ? "Campus events"
              : "Institutional Dossier Submitted",
        }),
      ).toBeVisible();
    },
  );

  it.each(["STUDENT", "ORGANIZER"] as const)(
    "resumes %s onboarding after verification creates a session",
    async (role) => {
      let sessionCreated = false;
      request.mockImplementation(async (url) => {
        if (url === "/api/auth/me") {
          if (!sessionCreated) return new Response(null, { status: 401 });
          return Response.json({
            id: "verified-user",
            email,
            role,
            status: role === "STUDENT" ? "ACTIVE" : "PENDING",
            organization:
              role === "STUDENT"
                ? null
                : {
                    verificationStatus: "PENDING",
                    application: {
                      id: "verified-application",
                      status: "PENDING",
                      reviewerNote: null,
                    },
                  },
            onboarding: {
              complete: role === "ORGANIZER",
              nextStep: role === "STUDENT" ? "SELECT_INTERESTS" : "NONE",
            },
          });
        }
        if (url === "/api/email-verification/verify-email") {
          sessionCreated = true;
          return Response.json({
            message: "Email verified successfully.",
            sessionCreated: true,
          });
        }
        if (url === "/api/student/preferences") {
          return Response.json({
            interests: [],
            university: null,
            academicField: null,
            studyLevel: null,
            opportunityFormat: null,
          });
        }
        throw new Error(`Unexpected request: ${String(url)}`);
      });

      mount(`/verify-email?email=${encodeURIComponent(email)}`);
      await userEvent.type(await screen.findByLabelText("Verification code"), code);
      await userEvent.click(
        await screen.findByRole("button", { name: "Verify email" }),
      );

      expect(
        await screen.findByRole("heading", {
          name:
            role === "STUDENT"
              ? "Your discovery preferences"
              : "Institutional Dossier Submitted",
        }),
      ).toBeVisible();
      expect(
        screen.queryByRole("navigation", { name: "Account" }),
      ).not.toBeInTheDocument();
      expect(
        request.mock.calls.some(([url]) => url === "/api/auth/login"),
      ).toBe(false);
      expect(
        request.mock.calls.some(
          ([url]) => url === "/api/organizer-applications/draft",
        ),
      ).toBe(false);
    },
  );

  it("registers a student with no academic fields and hands off verification recovery context without credentials", async () => {
    const recoveryToken = "registration-recovery-token";
    const expiresAt = new Date(Date.now() + 600000).toISOString();
    request.mockImplementation(async (url) => {
      if (url === "/api/auth/me") return new Response(null, { status: 401 });
      if (url === "/api/auth/register/student")
        return Response.json(
          {
            id: "new-student",
            email,
            verificationEmailSent: true,
            verificationRecoveryToken: recoveryToken,
            verificationExpiresAt: expiresAt,
          },
          { status: 201 },
        );
      if (url === "/api/email-verification/recovery-status") {
        return Response.json({
          verified: false,
          unavailable: false,
          expiresAt,
        });
      }
      throw new Error(`Unexpected request: ${String(url)}`);
    });
    mount("/register/student");
    for (const [label, value] of [
      ["First Name", "Sara"],
      ["Last Name", "Test"],
      ["Email Address", email],
      ["Account Password", "Example-password-2026!"],
      ["Confirm password", "Example-password-2026!"],
    ]) {
      fireEvent.change(screen.getByLabelText(label, { exact: true }), {
        target: { value },
      });
    }
    await userEvent.click(screen.getByRole("checkbox"));
    await userEvent.click(
      screen.getByRole("button", { name: "Create student account" }),
    );
    expect(
      await screen.findByRole("heading", { name: "Enter verification code" }),
    ).toBeVisible();
    const registration = request.mock.calls.find(
      ([url]) => url === "/api/auth/register/student",
    )!;
    const payload = JSON.parse(String(registration[1]?.body));
    expect(payload).not.toHaveProperty("university");
    expect(payload).not.toHaveProperty("academicField");
    expect(payload).not.toHaveProperty("studyLevel");
    expect(request.mock.calls.some(([url]) => url === "/api/auth/login")).toBe(
      false,
    );
    expect(
      request.mock.calls.some(
        ([url]) => url === "/api/organizer-applications/draft",
      ),
    ).toBe(false);
    await waitFor(() => {
      expect(request).toHaveBeenCalledWith(
        "/api/email-verification/recovery-status",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ recoveryToken }),
        }),
      );
    });
    expect(
      JSON.parse(sessionStorage.getItem("younity.emailVerification")!),
    ).toEqual({
      email,
      recoveryToken,
      flowId: expect.any(String),
      deliveryFailed: false,
      resendAvailableAt: Date.parse(expiresAt),
    });
  });
});
