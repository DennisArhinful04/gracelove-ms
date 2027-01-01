import { useState } from 'react';
import type { Branch, Member, UserProfile } from '../../types/chms';
import type { MemberGrowthProfile } from '../../lib/growthPipelineUtils';
import { SpiritualGrowthWorkspace } from '../members/SpiritualGrowthWorkspace';
import { MemberGrowthDrawerModal } from '../members/MemberGrowthDrawerModal';
import { SaasPageHeader } from '../ui/SaasPrimitives';

interface SpiritualPipelineViewProps {
  profile: UserProfile;
  branches: Branch[];
  selectedBranchId: string;
  members: Member[];
  onRefresh?: () => Promise<void>;
  refreshSignal: number;
}

export function SpiritualPipelineView({
  profile,
  branches,
  selectedBranchId,
  members,
  onRefresh,
  refreshSignal,
}: SpiritualPipelineViewProps) {
  const [growthTarget, setGrowthTarget] = useState<{
    member: Member;
    initialGrowth?: MemberGrowthProfile | null;
  } | null>(null);
  const [internalSignal, setInternalSignal] = useState(0);

  return (
    <div className="space-y-6">
      <SaasPageHeader
        breadcrumbs={[
          { label: 'Dashboard' },
          { label: 'Spiritual Pipeline' },
        ]}
        title="Spiritual Development Pipeline"
        description="Comprehensive 7-stage spiritual maturity tracking for all members, new converts, workers, and leaders across branches."
      />

      <SpiritualGrowthWorkspace
        profile={profile}
        branches={branches}
        selectedBranchId={selectedBranchId}
        members={members}
        onOpenMemberGrowth={(member, currentGrowth) =>
          setGrowthTarget({ member, initialGrowth: currentGrowth })
        }
        refreshSignal={refreshSignal + internalSignal}
      />

      <MemberGrowthDrawerModal
        open={Boolean(growthTarget)}
        onClose={() => setGrowthTarget(null)}
        profile={profile}
        member={growthTarget?.member || null}
        initialGrowth={growthTarget?.initialGrowth}
        onSaved={() => {
          setInternalSignal((n) => n + 1);
          if (onRefresh) void onRefresh();
        }}
      />
    </div>
  );
}
