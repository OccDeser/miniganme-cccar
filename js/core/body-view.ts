// 刚体的只读视图：画面层（js/game）按小写接口读车的位置、角度、速度、包围盒和接触点（原来的 planck 接口），
// 换成 Box2D 以后用这个视图包一层，画面层不用改。只能读，不能施力（物理只在 physics.ts 里建、在引擎里算）。
//   view.b 是真正的 b2Body
import { b2BodyType, b2Vec2, b2WorldManifold } from '@box2d/core';
import type { b2AABB, b2Body, b2Contact, b2ContactEdge, b2Fixture, XY } from '@box2d/core';

interface FixtureView { getNext(): FixtureView | null; getAABB(child: number): Readonly<b2AABB> }
interface ContactView { isTouching(): boolean; getWorldManifold(out: null): { points: b2Vec2[] } | null }
interface EdgeView { contact: ContactView; other: { isStatic(): boolean }; readonly next: EdgeView | null }

function fixtureView(f: b2Fixture | null): FixtureView | null {
  return f && { getNext: () => fixtureView(f.GetNext()), getAABB: (i: number) => f.GetAABB(i) };
}

const wm = new b2WorldManifold();
function contactView(c: b2Contact): ContactView {
  return {
    isTouching: () => c.IsTouching(),
    getWorldManifold() {
      const n = c.GetManifold().pointCount;
      if (!n) return null;
      c.GetWorldManifold(wm);
      return { points: wm.points.slice(0, n).map(p => p.Clone()) };
    },
  };
}

function edgeView(e: b2ContactEdge | null): EdgeView | null {
  if (!e) return null;
  return {
    contact: contactView(e.contact),
    other: { isStatic: () => e.other.GetType() === b2BodyType.b2_staticBody },
    get next() { return edgeView(e.next); },
  };
}

export class BodyView {
  constructor(readonly b: b2Body) {}
  getPosition() { return this.b.GetPosition(); }
  getAngle() { return this.b.GetAngle(); }
  getLinearVelocity() { return this.b.GetLinearVelocity(); }
  getAngularVelocity() { return this.b.GetAngularVelocity(); }
  getWorldCenter() { return this.b.GetWorldCenter(); }
  getWorldPoint(p: XY) { return this.b.GetWorldPoint(p, new b2Vec2()); }
  getMass() { return this.b.GetMass(); }
  getFixtureList() { return fixtureView(this.b.GetFixtureList()); }
  getContactList() { return edgeView(this.b.GetContactList()); }
}
