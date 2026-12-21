import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { FlashAdsLogo } from '../../components/ui/FlashAdsLogo';

export const LegalPage: React.FC<{ type: 'privacy' | 'terms' }> = ({ type }) => {
  const isPrivacy = type === 'privacy';
  return (
    <div className="min-h-screen bg-[#FAFAFA] py-10 px-4 sm:px-6">
      <div className="max-w-3xl mx-auto bg-white rounded-2xl border border-[#E5E7EB] p-6 sm:p-10 space-y-6">
        <div className="flex items-center justify-between gap-4 border-b border-[#E5E7EB] pb-4">
          <FlashAdsLogo size="sm" variant="light" />
          <Link
            to="/login"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#777777] hover:text-[#F36B32]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Sign In
          </Link>
        </div>

        <h1 className="text-2xl font-bold text-[#222222]">
          {isPrivacy ? 'Privacy Policy' : 'Terms of Service'}
        </h1>

        {isPrivacy ? (
          <div className="space-y-4 text-sm text-[#555555] leading-relaxed">
            <p>
              Flash Ads stores administrator account details, display metadata, uploaded advertising media, and device authentication records strictly to operate digital signage screens authorized by your organization.
            </p>
            <p>
              Administrator sessions use HTTP-only authentication cookies and CSRF tokens. Android signage player credentials are encrypted in Android Keystore and are never exposed in application logs.
            </p>
            <p>
              Uploaded media assets are stored in private cloud object storage and delivered exclusively to verified displays using short-lived authorized URLs.
            </p>
          </div>
        ) : (
          <div className="space-y-4 text-sm text-[#555555] leading-relaxed">
            <p>
              Access to the Flash Ads management dashboard and paired player devices is restricted to authorized administrators and registered displays.
            </p>
            <p>
              You are responsible for ensuring that all uploaded images and videos comply with applicable copyright, advertising, and local regulatory requirements.
            </p>
            <p>
              Revoked screens lose access immediately upon credential invalidation. Contact your system administrator for credential recovery or policy updates.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
