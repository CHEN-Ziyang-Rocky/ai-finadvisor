import React, {lazy,Suspense} from 'react';
import {signedIn} from '../utils/demo';
import Demo from '../pages/demo';
import { createBrowserRouter, Navigate, Outlet, useLocation } from 'react-router-dom';
import '../components/ProjectLinks/index.css';
// Keep research libraries, charts and account forms out of the public landing page.
function page(load){
    const View=lazy(load);
    return function RouteView(props){
        return <Suspense fallback={<p role="status">Loading research workspace…</p>}><View {...props}/></Suspense>;
    };
}
const Main=page(()=>import('../pages/main'));
const Evaluation=page(()=>import('../pages/evaluation'));
const Events=page(()=>import('../components/research/EventWatch'));
const Filings=page(()=>import('../pages/filings'));
const Dashboard=page(()=>import('../pages/user'));
const Overview=page(()=>import('../pages/overview'));
const Profile=page(()=>import('../pages/overview/Profile'));
const ResearchAssistant=page(()=>import('../pages/assistant'));
const DraftAssistant=page(()=>import('../pages/assistant/DraftAssistant'));
const Simulator=page(()=>import('../pages/tools/simulator'));
const Login=page(()=>import('../pages/login'));
const SignUp=page(()=>import('../pages/signup'));
function AssistantPage(){
    const {state,key}=useLocation();
    return state?.reviewInputs?<DraftAssistant key={key} inputs={state.reviewInputs}/>:<ResearchAssistant key={key} exposure={state?.exposure}/>;
}
function PublicLayout() {
    return <>
        <header className="public-project-header">
            <a className="public-project-brand" href="/"><img src="/brand-icon.svg" width="28" height="28" alt="" />Rocky Finance</a>
            <div className="home-nav">
              <a href="/filings">SEC filings</a><a href="/tools/assistant">Research assistant</a>
              {signedIn()?<a className="home-auth" href="/overview">My workspace</a>:<a className="home-auth" href="/login">Sign in</a>}
            </div>
        </header>
        <Outlet />
    </>;
}

export default createBrowserRouter([

    { Component: Main, children: [
        { path: 'overview', Component: Overview },
        { path: 'profile', Component: Profile },
        { path: 'user', Component: Dashboard },
        { path: 'tools/simulator', Component: Simulator },
        { path: 'tools/assistant', Component: AssistantPage },
    ] },
    { Component: PublicLayout, children: [
        { path: '/', Component: Demo },
        { path: '/demo', Component: ()=> <Navigate replace to={'/'+window.location.hash}/> },
        { path: '/evaluation', Component: Evaluation },
        { path: '/events', Component: Events },
        { path: '/filings', Component: Filings },
        { path: '/login', Component: Login },
        { path: '/signup', Component: SignUp },
    ] },
    { path: '*', element: <Navigate to="/" replace /> },
]);
