'use client';

import {
  can,
  INVITE_ROLES,
  WORKSPACE_ROLES,
  type InviteInput,
  type WorkspaceMember,
  type WorkspaceRole,
  type WorkspaceTeam,
} from '@gridbase/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Users } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useSession } from '@/components/account';
import { QueryState } from '@/components/query-state';
import { LinkField } from '@/components/share-dialog';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { NativeSelect } from '@/components/ui/native-select';
import { api } from '@/lib/api';
import { roles } from '@/lib/roles';
import { cn } from '@/lib/utils';

/** Who can work in a workspace. Owners can invite others and change this. */
export function TeamDialog({ workspaceId, small }: { workspaceId: string; small?: boolean }) {
  const [open, setOpen] = useState(false);
  const team = useQuery({
    queryKey: ['team', workspaceId],
    queryFn: () => api.getTeam(workspaceId),
    enabled: open,
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="outline" size={small ? 'sm' : 'default'} />}>
        <Users />
        <span className={cn(small && 'max-sm:sr-only')}>Team</span>
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Team</DialogTitle>
          <DialogDescription>
            Everyone here can open all bases of this workspace. What they can do there depends on
            their role.
          </DialogDescription>
        </DialogHeader>
        <QueryState query={team}>
          {(data) => <Team workspaceId={workspaceId} team={data} />}
        </QueryState>
      </DialogContent>
    </Dialog>
  );
}

function Team({ workspaceId, team }: { workspaceId: string; team: WorkspaceTeam }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const myId = useSession().data?.user.id;
  const isOwner = can(team.members.find(({ id }) => id === myId)?.role, 'manage');
  const change = useMutation({
    mutationFn: (action: () => Promise<unknown>) => action(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['team', workspaceId] }),
  });

  async function leave() {
    await api.removeMember(workspaceId, myId!);
    queryClient.removeQueries({ queryKey: ['team', workspaceId] });
    router.replace('/app');
    void queryClient.invalidateQueries({ queryKey: ['workspaces'] });
    void queryClient.invalidateQueries({ queryKey: ['bases'] });
  }

  /** Whoever changes their own role sees the rest of the app change with it. */
  async function setRole(id: string, role: WorkspaceRole) {
    await api.setRole(workspaceId, id, role);
    if (id === myId) void queryClient.invalidateQueries();
  }

  return (
    <>
      {isOwner && (
        <Invite
          invite={team.invite}
          disabled={change.isPending}
          onCreate={(role) => change.mutate(() => api.createInvite(workspaceId, { role }))}
          onEnd={() => change.mutate(() => api.endInvite(workspaceId))}
        />
      )}
      <ul aria-label="Members" className="flex flex-col divide-y">
        {team.members.map((member) => (
          <Member
            key={member.id}
            member={member}
            isMe={member.id === myId}
            isOwner={isOwner}
            disabled={change.isPending}
            onRole={(role) => change.mutate(() => setRole(member.id, role))}
            onRemove={() =>
              change.mutate(
                member.id === myId ? leave : () => api.removeMember(workspaceId, member.id),
              )
            }
          />
        ))}
      </ul>
      {change.error && (
        <p role="alert" className="text-destructive">
          {change.error.message}
        </p>
      )}
      <section aria-label="Roles" className="border-t pt-4">
        <dl className="flex flex-col gap-1 text-muted-foreground">
          {WORKSPACE_ROLES.map((role) => (
            <div key={role}>
              <dt className="inline font-medium text-foreground">{roles[role].name}</dt>{' '}
              <dd className="inline">can {roles[role].can}.</dd>
            </div>
          ))}
        </dl>
      </section>
    </>
  );
}

interface InviteProps {
  invite: WorkspaceTeam['invite'];
  disabled: boolean;
  onCreate: (role: InviteInput['role']) => void;
  onEnd: () => void;
}

/** Everyone who joins with a link gets the same role. Another role needs a new link. */
function Invite({ invite, disabled, onCreate, onEnd }: InviteProps) {
  const [role, setRole] = useState<InviteInput['role']>(
    INVITE_ROLES.find((other) => other === invite?.role) ?? 'EDITOR',
  );
  return (
    <section aria-label="Invite" className="flex flex-col gap-2.5 rounded-lg border p-3">
      <p className="font-medium">Invite with a link</p>
      {invite && (
        <>
          <LinkField
            label="Invite link"
            link={`${window.location.origin}/app/join/${invite.token}`}
          />
          <p className="text-muted-foreground">
            Anyone with this link can join until {new Date(invite.expiresAt).toLocaleDateString()},
            with the role “{roles[invite.role].name}”. Send it only to people you trust. It also
            ends when you remove someone or change a role.
          </p>
        </>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2">
          Join as
          <NativeSelect
            className="w-auto"
            value={role}
            disabled={disabled}
            onChange={(event) => setRole(event.target.value as InviteInput['role'])}
          >
            <RoleOptions of={INVITE_ROLES} />
          </NativeSelect>
        </label>
        <Button
          variant={invite ? 'outline' : 'default'}
          disabled={disabled}
          onClick={() => onCreate(role)}
        >
          {invite ? 'Replace the link' : 'Create an invite link'}
        </Button>
        {invite && (
          <Button variant="ghost" disabled={disabled} onClick={onEnd}>
            End the link
          </Button>
        )}
      </div>
    </section>
  );
}

function RoleOptions({ of }: { of: readonly WorkspaceRole[] }) {
  return of.map((role) => (
    <option key={role} value={role}>
      {roles[role].name}
    </option>
  ));
}

interface MemberProps {
  member: WorkspaceMember;
  isMe: boolean;
  /** Whether the one who looks at this is an owner. */
  isOwner: boolean;
  disabled: boolean;
  onRole: (role: WorkspaceRole) => void;
  onRemove: () => void;
}

function Member({ member, isMe, isOwner, disabled, onRole, onRemove }: MemberProps) {
  const [asking, setAsking] = useState(false);
  const { name, email, role } = member;
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
      <div className="min-w-40 flex-1">
        <p className="truncate font-medium">
          {name}
          {isMe && <span className="font-normal text-muted-foreground"> (you)</span>}
        </p>
        <p className="truncate text-muted-foreground">{email}</p>
      </div>
      {asking ? (
        <>
          <Button variant="destructive" size="sm" disabled={disabled} onClick={onRemove}>
            {isMe ? 'Leave this workspace' : 'Remove'}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setAsking(false)}>
            Cancel
          </Button>
        </>
      ) : (
        <>
          {isOwner ? (
            <span>
              <NativeSelect
                aria-label={`Role of ${name}`}
                value={role}
                disabled={disabled}
                onChange={(event) => onRole(event.target.value as WorkspaceRole)}
              >
                <RoleOptions of={WORKSPACE_ROLES} />
              </NativeSelect>
            </span>
          ) : (
            <span className="text-muted-foreground">{roles[role].name}</span>
          )}
          {(isOwner || isMe) && (
            <Button
              variant="ghost"
              size="sm"
              aria-label={isMe ? 'Leave' : `Remove ${name}`}
              onClick={() => setAsking(true)}
            >
              {isMe ? 'Leave' : 'Remove'}
            </Button>
          )}
        </>
      )}
    </li>
  );
}
