import { User } from '@api/users/domain'

export default interface IMessageSender {
  send(
    subject: string,
    to: User[],
    message: string,
    replacements: { [key: string]: string },
  ): Promise<void>
}
